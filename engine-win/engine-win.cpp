#include <iostream>
#include <unordered_map>

#include <ACanvas.hpp>
#include <cat.hpp>
#include <DigitalKeyboard.hpp>
#include <FileReader.hpp>
#include <hwGamepad.hpp>
#include <json.hpp>
#include <main.hpp>
#include <os.hpp>
#include <RasterFont.hpp>
#include <RenderTarget.hpp>
#include <string.hpp>
#include <unicode.hpp>
#include <UniquePtr.hpp>
#include <Window.hpp>

#include <lua.hpp>

using namespace soup;

static lua_Integer last_sprite_id = 0;

struct Drawable
{
	enum Type : uint8_t
	{
		kSprite,
		kText,
	};

	const lua_Integer id;
	lua_Number x = 0;
	lua_Number y = 0;
	uint32_t z = 0;
	const Type type;

	Drawable(Type type) noexcept
		: id(++last_sprite_id), type(type)
	{
	}

	virtual ~Drawable() = default;
};

struct Sprite : public Drawable
{
	ACanvas c;

	Sprite(const std::string& path)
		: Drawable(kSprite)
	{
		FileReader fr(path);
		c = ACanvas::fromPng(fr);
	}
};

struct Text : public Drawable
{
	std::u32string text;
	Rgb colour;
	uint8_t scale;

	Text(const std::string& text, Rgb colour, uint8_t scale)
		: Drawable(kText), text(unicode::utf8_to_utf32(text)), colour(colour), scale(scale)
	{
	}
};

static std::vector<soup::UniquePtr<Drawable>> drawables{};
static bool need_redraw = false;

static Drawable* drawable_by_id(lua_Integer id)
{
	for (const auto& d : drawables)
	{
		if (d->id == id)
		{
			return d.get();
		}
	}
	return nullptr;
}

struct NamedInput
{
	enum Type : uint8_t
	{
		kAxis,
		kButton
	};

	Type type;
	soup::Key kbm = soup::KEY_NONE;
	soup::Key kbm2 = soup::KEY_NONE; // for kAxis
	union
	{
		float hwGamepad::Status::* pad_axis = nullptr;
		uint8_t pad_btn;
	};
};
static std::unordered_map<std::string, NamedInput> input_spec;
static DigitalKeyboard kbd;
static hwGamepad pad;
static hwGamepad::Status padstat;
static bool ignore_input = false;

static lua_Number pad_analogue_fix(float fval)
{
	auto val = (static_cast<lua_Number>(fval) - 0.5) * 2.0; // 0.0f..1.0f -> -1.0..1.0
	if (std::abs(val) < 0.05) { val = 0.0; } // Deadzone
	return val;
}

static lua_Number get_input_value(const std::string& name)
{
	if (!ignore_input)
	{
		const auto e = input_spec.find(name);
		SOUP_ASSERT(e != input_spec.end());
		if (e->second.type == NamedInput::kAxis)
		{
			const bool left_pressed = kbd.keys[e->second.kbm];
			const bool right_pressed = kbd.keys[e->second.kbm2];
			if (left_pressed != right_pressed)
			{
				return left_pressed ? -1.0 : 1.0;
			}
			if (!pad.disconnected)
			{
				return pad_analogue_fix(padstat.*e->second.pad_axis);
			}
		}
		else
		{
			if (kbd.keys[e->second.kbm]
				|| (!pad.disconnected && padstat.buttons[e->second.pad_btn])
				)
			{
				return 1.0;
			}
		}
	}
	return 0.0;
}

static RasterFont simple8_custom;
static std::unordered_map<std::string, std::string> strings;

static std::string best_language_match(const std::vector<std::string>& haystack, const std::string& needle)
{
	// Direct match (e.g., en -> en)
	if (std::find(haystack.begin(), haystack.end(), needle) != haystack.end())
	{
		return needle;
	}

	// Match base language (e.g., en-GB -> en)
	if (const auto base = needle.substr(0, 2); std::find(haystack.begin(), haystack.end(), base) != haystack.end())
	{
		return base;
	}

	// Try for "en"
	if (needle != "en" && std::find(haystack.begin(), haystack.end(), "en") != haystack.end())
	{
		return "en";
	}

	// I give up
	return haystack.at(0);
}

static Window w;

int entry(std::vector<std::string>&& args, bool)
{
	if (!std::filesystem::is_regular_file("meta.json"))
	{
		std::filesystem::current_path("game");
	}

	auto L = luaL_newstate();
	luaL_openlibs(L);
	luaL_dostring(L, "yield = coroutine.yield");
	lua_register(L, "viewport_size", ([](lua_State* L)
	{
		const auto [width, height] = w.getSize();
		lua_pushinteger(L, width);
		lua_pushinteger(L, height);
		return 2;
	}));
	lua_register(L, "new_sprite", [](lua_State* L)
	{
		auto path = lua_tostring(L, -1);
		const auto& d = drawables.emplace_back(soup::make_unique<Sprite>(path));
		lua_pushinteger(L, d->id);
		//std::cout << "new_sprite: loaded " << path << ": " << static_cast<Sprite*>(d.get())->c.width << "x" << static_cast<Sprite*>(d.get())->c.height << " pixels\n";
		need_redraw = true;
		return 1;
	});
	lua_register(L, "text_measure", ([](lua_State* L)
	{
		auto e = strings.find(lua_tostring(L, 1));
		SOUP_ASSERT(e != strings.end());
		const auto [width, height] = simple8_custom.measure(e->second);
		lua_pushinteger(L, width);
		lua_pushinteger(L, height);
		return 2;
	}));
	lua_register(L, "new_text", [](lua_State* L)
	{
		auto e = strings.find(lua_tostring(L, 1));
		SOUP_ASSERT(e != strings.end());
		auto colour = luaL_checkinteger(L, 2);
		auto scale = luaL_checkinteger(L, 3);
		const auto& d = drawables.emplace_back(soup::make_unique<Text>(e->second, colour, scale));
		lua_pushinteger(L, d->id);
		need_redraw = true;
		return 1;
	});
	lua_register(L, "drawable_move", [](lua_State* L)
	{
		if (auto d = drawable_by_id(luaL_checkinteger(L, 1)))
		{
			const auto x = luaL_checknumber(L, 2);
			const auto y = luaL_checknumber(L, 3);
			if (x || y)
			{
				d->x += x;
				d->y += y;
				need_redraw = true;
			}
		}
		return 0;
	});
	lua_register(L, "drawable_move_to", [](lua_State* L)
	{
		if (auto d = drawable_by_id(luaL_checkinteger(L, 1)))
		{
			const auto x = luaL_checknumber(L, 2);
			const auto y = luaL_checknumber(L, 3);
			if (x != d->x || y != d->y)
			{
				d->x = x;
				d->y = y;
				need_redraw = true;
			}
		}
		return 0;
	});
	lua_register(L, "drawable_set_z", [](lua_State* L)
	{
		if (auto d = drawable_by_id(luaL_checkinteger(L, 1)))
		{
			const uint32_t z = luaL_checkinteger(L, 2);
			if (z != d->z)
			{
				d->z = z;
				std::sort(drawables.begin(), drawables.end(), [](const soup::UniquePtr<Drawable>& a, const soup::UniquePtr<Drawable>& b)
				{
					return (a->z != b->z) ? (a->z < b->z) : (a->id < b->id);
				});
				need_redraw = true;
			}
		}
		return 0;
	});
	lua_register(L, "delete_drawable", [](lua_State* L)
	{
		const auto id = luaL_checkinteger(L, 1);
		for (auto it = drawables.begin(); it != drawables.end(); ++it)
		{
			if ((*it)->id == id)
			{
				drawables.erase(it);
				need_redraw = true;
				break;
			}
		}
		return 0;
	});
	lua_register(L, "get_input_value", [](lua_State* L)
	{
		lua_pushnumber(L, get_input_value(pluto_checkstring(L, 1)));
		return 1;
	});

	auto pjMeta = json::decode(string::fromFile("meta.json"));
	auto& jMeta = pjMeta->asObj();
	const char* name = "Star Engine Web Frontend";
	if (auto pjName = jMeta.find("name"))
	{
		name = pjName->asStr().value.c_str();
	}
	if (auto pjInput = jMeta.find("input"))
	{
		auto& jInput = pjInput->asObj();
		for (auto& e : jInput)
		{
			NamedInput& ni = input_spec.emplace(e.first->asStr(), NamedInput{
				e.second->asObj().at("type").asStr() == "axis" ? NamedInput::kAxis : NamedInput::kButton
			}).first->second;
			if (ni.type == NamedInput::kAxis)
			{
				auto& jKbm = e.second->asObj().at("kbm").asArr().at(0).asStr();
				auto& jKbm2 = e.second->asObj().at("kbm").asArr().at(1).asStr();
				ni.kbm = string_to_soup_key(jKbm.data(), jKbm.size());
				ni.kbm2 = string_to_soup_key(jKbm2.data(), jKbm2.size());
				SOUP_ASSERT(ni.kbm != soup::KEY_NONE);
				SOUP_ASSERT(ni.kbm2 != soup::KEY_NONE);
				auto& jPad = e.second->asObj().at("pad").asStr();
				if (jPad == "LSTICK.x")
				{
					ni.pad_axis = &hwGamepad::Status::left_stick_x;
				}
				else if (jPad == "LSTICK.y")
				{
					ni.pad_axis = &hwGamepad::Status::left_stick_y;
				}
				else if (jPad == "RSTICK.x")
				{
					ni.pad_axis = &hwGamepad::Status::right_stick_x;
				}
				else if (jPad == "RSTICK.y")
				{
					ni.pad_axis = &hwGamepad::Status::right_stick_y;
				}
				// Analogue triggers omitted because not all gamepads have them and the web gamepad standard doesn't have a way to query them
			}
			else
			{
				auto& jKbm = e.second->asObj().at("kbm").asStr();
				ni.kbm = string_to_soup_key(jKbm.data(), jKbm.size());
				SOUP_ASSERT(ni.kbm != soup::KEY_NONE);
				auto& jPad = e.second->asObj().at("pad").asStr();
				if (jPad == "ACT_DOWN")
				{
					ni.pad_btn = soup::BTN_ACT_DOWN;
				}
				else if (jPad == "ACT_RIGHT")
				{
					ni.pad_btn = soup::BTN_ACT_RIGHT;
				}
				else if (jPad == "ACT_LEFT")
				{
					ni.pad_btn = soup::BTN_ACT_LEFT;
				}
				else if (jPad == "ACT_UP")
				{
					ni.pad_btn = soup::BTN_ACT_UP;
				}
			}
		}
	}
	if (auto pjStringsFolder = jMeta.find("strings_folder"))
	{
		std::vector<std::string> options;
		for (const auto& e : std::filesystem::directory_iterator(pjStringsFolder->asStr().value))
		{
			const auto name = string::fixType(e.path().filename().u8string());
			if (name.ends_with(".cat.txt"))
			{
				options.emplace_back(name.substr(0, name.size() - 8));
			}
		}

		wchar_t locale_name[LOCALE_NAME_MAX_LENGTH] = { 0 };
		GetUserDefaultLocaleName(locale_name, LOCALE_NAME_MAX_LENGTH);

		const std::string lang = best_language_match(options, unicode::utf16_to_utf8(std::wstring(locale_name)));

		FileReader fr(std::filesystem::path(pjStringsFolder->asStr().value) / (lang + ".cat.txt"));
		if (auto root = cat::parse(fr))
		{
			for (auto& e : root->children)
			{
				auto& value = strings.emplace(std::move(e->name), std::move(e->value)).first->second;
				string::replaceAll(value, "<ACT_DOWN>", "");
				string::replaceAll(value, "<ACT_RIGHT>", "");
				string::replaceAll(value, "<ACT_LEFT>", "");
				string::replaceAll(value, "<ACT_UP>", "");
				string::replaceAll(value, "<LSTICK>", "");
				string::replaceAll(value, "<RSTICK>", "");
			}
		}
		static const unsigned char bin[] = {0,8,65,7,8,0,8,10,69,228,19,5,131,66,5,8,0,47,198,23,99,124,67,5,8,0,62,132,16,66,240,68,5,8,0,47,198,24,99,124,69,5,8,0,63,132,23,66,248,70,5,8,0,63,132,23,66,8,71,5,8,0,62,132,30,99,116,72,5,8,0,49,198,31,99,140,73,5,8,0,159,16,66,8,249,74,5,8,0,31,66,8,97,116,75,5,8,0,49,166,147,98,140,76,5,8,0,33,132,16,66,248,77,7,8,0,193,113,53,25,12,6,131,78,6,8,0,225,88,166,113,24,134,79,5,8,0,46,198,24,99,116,80,4,8,0,151,121,17,17,81,5,8,0,46,198,24,99,178,82,4,8,0,151,121,153,153,83,4,8,0,30,97,136,120,84,5,8,0,159,16,66,8,33,85,5,8,0,49,198,24,99,116,166,193,8,8,0,63,32,32,32,32,32,32,127,86,7,8,0,193,160,72,36,162,80,16,87,11,8,0,33,12,161,136,68,36,37,170,80,5,17,168,193,8,8,0,0,127,64,64,127,64,64,127,88,5,8,0,49,42,162,98,140,89,5,8,0,49,70,69,8,33,90,6,8,0,63,8,33,132,16,252,97,5,5,3,6,185,100,1,178,192,8,8,0,80,80,2,62,17,16,8,4,98,4,8,0,17,113,153,121,99,4,5,3,30,17,14,100,5,8,0,8,33,151,82,178,101,4,5,3,150,23,14,102,4,8,0,44,114,34,34,183,192,8,8,0,7,0,71,64,64,32,16,15,103,4,6,3,150,142,104,104,4,8,0,17,113,153,153,185,192,8,8,0,127,64,32,16,8,20,34,65,105,1,7,1,125,106,2,8,1,162,106,107,4,7,1,145,53,149,9,108,1,7,1,127,109,5,5,3,171,198,24,1,158,193,8,8,0,127,64,32,16,10,4,8,16,46,1,1,7,1,110,3,5,3,107,91,111,4,5,3,150,153,6,48,5,8,0,46,230,58,99,116,112,4,7,3,151,153,23,1,49,3,8,0,60,73,146,113,4,7,3,158,153,142,8,50,5,8,0,14,66,23,66,112,114,4,5,3,61,17,1,51,4,8,0,135,120,136,120,115,3,5,3,142,56,52,5,8,0,152,202,248,33,132,116,3,6,2,186,36,2,53,5,8,0,63,132,7,97,116,117,4,5,3,153,153,6,54,5,8,0,62,132,23,99,116,118,5,5,3,49,70,69,0,55,5,8,0,31,66,132,8,33,119,7,5,3,201,100,82,69,1,56,5,8,0,46,70,23,99,116,120,3,5,3,173,90,57,5,8,0,46,70,15,97,116,121,3,5,3,109,21,122,4,5,3,143,36,15,144,193,8,8,0,80,80,0,10,10,10,10,17,32,3,1,7,0,44,2,2,7,6,58,1,4,4,9,59,2,5,4,130,1,63,5,8,0,46,66,68,8,32,154,170,9,8,0,170,2,0,10,0,40,0,160,42,221,251,5,11,11,254,32,128,3,34,232,226,183,223,123,143,59,248,128,2,8,0,33,1,8,0,191,43,5,5,1,132,124,66,0,45,5,1,3,31,154,193,8,6,0,32,80,36,10,17,32,42,5,5,1,81,17,21,1,159,193,8,7,1,127,0,0,127,0,0,127,47,5,8,0,16,34,66,68,8,92,5,8,0,33,8,66,16,132,95,5,1,7,31,40,3,8,0,84,146,136,41,3,8,0,17,73,42,91,3,8,0,79,146,228,173,193,8,8,0,127,65,65,65,65,65,65,127,93,3,8,0,39,73,242,39,1,8,0,6,38,7,8,0,134,68,194,144,140,69,220,64,8,9,0,60,66,153,161,185,165,89,2,124,162,192,8,8,0,127,32,20,12,4,4,2,1,161,192,6,5,3,31,228,8,1,164,192,7,8,0,32,8,67,145,64,32,16,163,192,5,5,3,136,152,66,0,166,192,8,8,0,8,127,65,64,64,32,16,8,165,192,4,5,3,114,69,2,168,192,8,8,0,127,8,8,8,8,8,8,127,167,192,6,5,3,31,65,16,31,170,192,8,8,0,16,127,16,24,20,18,17,8,169,192,6,5,3,200,199,40,9,179,193,8,8,0,7,0,64,64,64,32,16,15,171,192,8,8,0,4,127,68,68,68,68,66,49,172,192,8,8,0,80,80,2,31,18,18,18,9,173,192,8,8,0,8,62,8,127,8,8,8,8,174,192,8,8,0,80,80,2,7,2,7,2,2,175,192,8,8,0,2,126,66,65,64,32,16,8,176,192,8,8,0,80,80,2,30,17,16,8,4,177,192,8,8,0,2,126,34,33,32,16,8,4,179,192,8,8,0,127,64,64,64,64,64,64,127,180,192,8,8,0,80,80,0,15,8,8,8,15,181,192,7,8,0,18,201,79,34,145,32,8,182,192,8,8,0,80,80,10,31,10,10,8,4,184,192,8,8,0,80,80,7,32,39,32,16,15,186,192,8,8,0,80,80,0,31,8,4,10,17,187,192,8,8,0,2,127,66,34,18,2,2,126,188,192,8,8,0,80,80,2,31,18,10,2,30,189,192,8,8,0,65,65,65,64,64,32,16,15,190,192,8,8,0,80,80,1,33,33,32,16,15,191,192,8,8,0,2,126,66,73,80,32,80,8,128,193,8,8,0,80,80,2,14,9,10,4,10,129,193,8,8,0,127,8,127,8,8,8,4,2,130,193,9,8,0,160,64,125,32,240,129,0,1,1,132,193,8,8,0,69,69,69,64,64,32,16,15,133,193,8,8,0,80,80,5,37,37,32,16,15,131,193,6,5,3,69,5,65,15,134,193,8,8,0,62,0,127,8,8,8,8,4,135,193,9,8,0,160,64,125,32,240,129,0,1,1,136,193,5,8,0,33,140,146,66,8,137,193,6,8,0,105,58,20,73,16,4,138,193,8,8,0,8,8,127,8,8,8,4,2,139,193,8,8,0,0,0,62,0,0,127,0,0,140,193,8,8,0,127,64,64,68,40,16,40,68,141,193,8,8,0,8,127,32,16,8,28,42,73,142,193,7,8,0,32,16,4,130,32,8,2,143,193,8,8,0,20,20,20,20,20,20,34,65,145,193,8,8,0,32,80,32,10,10,10,10,17,146,193,7,8,0,129,64,232,19,8,4,126,147,193,8,8,0,80,80,1,17,15,1,1,31,148,193,8,8,0,32,80,33,9,7,1,1,31,149,193,8,8,0,127,64,64,64,32,16,8,4,150,193,8,8,0,80,80,0,15,8,8,4,2,151,193,8,8,0,32,80,32,15,8,8,4,2,152,193,7,4,2,4,69,4,4,153,193,8,6,0,80,80,4,10,17,32,155,193,8,8,0,8,8,127,8,42,73,8,8,156,193,8,8,0,80,80,4,4,31,4,21,21,157,193,8,8,0,64,160,68,4,31,4,21,21,160,193,8,8,0,8,8,4,4,18,34,127,64,161,193,8,8,0,64,64,68,40,16,40,68,3,162,193,8,8,0,62,8,127,8,8,8,8,120,164,193,8,8,0,2,127,66,34,18,2,2,2,163,193,5,8,0,0,128,240,82,9,165,193,5,4,4,135,144,7,167,193,4,5,3,71,71,7,169,193,8,8,0,62,0,127,64,64,32,16,8,170,193,5,8,0,41,165,148,16,17,171,193,8,8,0,20,20,20,20,20,84,82,49,172,193,8,8,0,1,1,1,65,33,17,9,7,175,193,8,8,0,127,65,65,64,64,32,16,8,178,193,8,8,0,127,64,127,64,64,32,16,8,188,193,7,1,3,63,187,193,6,2,3,12,3,192,252,4,9,9,0,16,80,64,16,84,84,16,4,28,16,0,193,252,4,9,9,0,16,80,64,16,84,92,16,4,20,16,0,194,252,4,9,9,0,16,80,64,16,116,84,16,4,20,16,0,195,252,4,9,9,0,16,112,64,16,84,84,16,4,20,16,0,196,252,4,9,9,0,124,4,37,76,152,48,97,78,65,124,0,197,252,4,9,9,0,124,4,101,76,153,49,101,74,65,124,0,};
		simple8_custom.importBin(bin, sizeof(bin));
	}
	const char* entrypoint = "main.pluto";
	if (auto pjEntrypoint = jMeta.find("entrypoint"))
	{
		entrypoint = pjEntrypoint->asStr().value.c_str();
	}

	const auto coro = lua_newthread(L);
	if (luaL_loadfile(coro, entrypoint) != LUA_OK)
	{
		std::cout << lua_tostring(L, -1);
		return 1;
	}

	unsigned int width = 1920;
	unsigned int height = 1080;
	if (MONITORINFO mi = { sizeof(mi) }; GetMonitorInfo(MonitorFromPoint(POINT{ 0, 0 }, MONITOR_DEFAULTTOPRIMARY), &mi))
	{
		width = mi.rcMonitor.right  - mi.rcMonitor.left;
		height = mi.rcMonitor.bottom - mi.rcMonitor.top;
	}
	w = Window::create(name, width, height);
	w.setResizable(true);
	w.setDrawFunc([](Window, RenderTarget& rt)
	{
		for (const auto& d : drawables)
		{
			if (d->type == Drawable::kSprite)
			{
				rt.drawCanvas(static_cast<unsigned int>(d->x), static_cast<unsigned int>(d->y), static_cast<Sprite*>(d.get())->c);
			}
			else if (d->type == Drawable::kText)
			{
				rt.drawText(static_cast<unsigned int>(d->x), static_cast<unsigned int>(d->y), static_cast<Text*>(d.get())->text, simple8_custom, static_cast<Text*>(d.get())->colour, static_cast<Text*>(d.get())->scale);
			}
		}
	});
	pjMeta.reset(); // no longer need 'jMeta', 'name' or 'entrypoint'; release underlying allocations
	pad.disconnected = true;
	while (Window::tickMessages())
	{
		kbd.update();
		if (!pad.disconnected)
		{
			if (pad.hasStatusUpdate())
			{
				padstat = pad.receiveStatus();
			}
		}
		else
		{
			auto all = hwGamepad::getAll(true);
			if (!all.empty())
			{
				pad = std::move(all[0]);
			}
		}
		ignore_input = (Window::getFocused().h != w.h);

		int nres;
		if (lua_resume(coro, L, 0, &nres) != LUA_YIELD)
		{
			std::cout << lua_tostring(coro, -1);
			return 1;
		}
		if (need_redraw)
		{
			need_redraw = false;
			//std::cout << "redrawing\n";
			w.redraw();
			if (!Window::tickMessages())
			{
				break;
			}
		}
		os::sleep(1000 / 60); // would need fastSleep for >60 FPS
	}
	return 0;
}

SOUP_MAIN_GUI(entry);

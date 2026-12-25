#include <iostream>

#include <ACanvas.hpp>
#include <DigitalKeyboard.hpp>
#include <FileReader.hpp>
#include <os.hpp>
#include <RenderTarget.hpp>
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

static DigitalKeyboard kbd;

int main()
{
	std::filesystem::current_path("example-game"); // TODO

	auto L = luaL_newstate();
	luaL_openlibs(L);
	luaL_dostring(L, "yield = coroutine.yield");
	lua_register(L, "viewport_size", [](lua_State* L)
	{
		lua_pushinteger(L, 1920);
		lua_pushinteger(L, 1080);
		return 2;
	});
	lua_register(L, "new_sprite", [](lua_State* L)
	{
		auto path = lua_tostring(L, -1);
		const auto& d = drawables.emplace_back(soup::make_unique<Sprite>(path));
		lua_pushinteger(L, d->id);
		//std::cout << "new_sprite: loaded " << path << ": " << static_cast<Sprite*>(d.get())->c.width << "x" << static_cast<Sprite*>(d.get())->c.height << " pixels\n";
		need_redraw = true;
		return 1;
	});
	/*lua_register(L, "new_text", [](lua_State* L)
	{
		// TODO
		return 0;
	});*/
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
				break;
			}
		}
		return 0;
	});
	lua_register(L, "get_input_value", [](lua_State* L)
	{
		lua_pushnumber(L, kbd.keys[KEY_A] ? 1.0 : 0.0); // TODO
		return 1;
	});

	// TODO: meta.json
	const auto coro = lua_newthread(L);
	if (luaL_loadfile(coro, "main.pluto") != LUA_OK)
	{
		std::cout << lua_tostring(L, -1);
		return 1;
	}

	auto w = Window::create("Star Engine Windows Frontend", 1920, 1080);
	w.setDrawFunc([](Window, RenderTarget& rt)
	{
		for (const auto& d : drawables)
		{
			if (d->type == Drawable::kSprite)
			{
				rt.drawCanvas(static_cast<unsigned int>(d->x), static_cast<unsigned int>(d->y), static_cast<Sprite*>(d.get())->c);
			}
		}
	});
	//w.runMessageLoop();
	while (w.tickMessages())
	{
		kbd.update();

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
			if (!w.tickMessages())
			{
				break;
			}
		}
		os::sleep(1000 / 60); // would need fastSleep for >60 FPS
	}
	return 0;
}

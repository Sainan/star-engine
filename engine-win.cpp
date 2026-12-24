#include <iostream>

#include <Canvas.hpp>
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
	unsigned int x = 0;
	unsigned int y = 0;
	const Type type;

	Drawable(Type type) noexcept
		: id(++last_sprite_id), type(type)
	{
	}

	virtual ~Drawable() = default;
};

struct Sprite : public Drawable
{
	Canvas c;

	Sprite(const std::string& path)
		: Drawable(kSprite)
	{
		FileReader fr(path);
		c = Canvas::fromPng(fr);
	}
};

static std::vector<soup::UniquePtr<Drawable>> drawables{};
static bool need_redraw = false;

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
		const auto& d = drawables.emplace_back(soup::make_unique<Sprite>(path)); // TODO: Need to handle transparency
		lua_pushinteger(L, d->id);
		std::cout << "new_sprite: loaded " << path << ": " << static_cast<Sprite*>(d.get())->c.width << "x" << static_cast<Sprite*>(d.get())->c.height << " pixels\n";
		need_redraw = true;
		return 0;
	});
	/*lua_register(L, "new_text", [](lua_State* L)
	{
		// TODO
		return 0;
	});*/
	lua_register(L, "drawable_move", [](lua_State* L)
	{
		// TODO
		return 0;
	});
	lua_register(L, "drawable_move_to", [](lua_State* L)
	{
		// TODO
		return 0;
	});
	lua_register(L, "drawable_set_z", [](lua_State* L)
	{
		// TODO
		return 0;
	});
	lua_register(L, "delete_drawable", [](lua_State* L)
	{
		// TODO
		return 0;
	});
	lua_register(L, "get_input_value", [](lua_State* L)
	{
		lua_pushnumber(L, 0); // TODO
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
				rt.drawCanvas(d->x, d->y, static_cast<Sprite*>(d.get())->c);
			}
		}
	});
	//w.runMessageLoop();
	while (w.tickMessages())
	{
		int nres;
		if (lua_resume(coro, L, 0, &nres) != LUA_YIELD)
		{
			std::cout << lua_tostring(coro, -1);
			return 1;
		}
		if (need_redraw)
		{
			need_redraw = false;
			std::cout << "redrawing\n";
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

#!/usr/bin/env node

const fs = require("node:fs");
const path = require("node:path");

if (process.argv[2] == "dev") {
	const chokidar = require("chokidar");

	if (process.argv[3] == "--win") {
		if (!fs.existsSync(path.join(__dirname, "engine-win/engine-win.exe"))) {
			console.error(`Please run 'sun' in ${path.join(__dirname, "engine-win")} to compile the executable. Don't have sun? https://github.com/calamity-inc/Sun`);
			process.exit(1);
		}

		const { spawn } = require("node:child_process");

		let proc = spawn(path.join(__dirname, "engine-win/engine-win.exe"));

		chokidar.watch(process.cwd(), {
			ignoreInitial: true,
			ignored: (file) => /(^|[\\/])(node_modules|\.git)([\\/]|$)/.test(path.relative(process.cwd(), file)),
			awaitWriteFinish: { stabilityThreshold: 100, pollInterval: 20 },
		}).on("change", changedFile => {
			console.log(`${changedFile} was modified, restarting game`);
			proc.once("exit", () => {
				proc = spawn(path.join(__dirname, "engine-win/engine-win.exe"));
			});
			proc.kill();
		});
	} else {
		const express = require("express");
		const { WebSocketServer, WebSocket } = require("ws");

		const app = express();

		app.get("/", (req, res) => {
			res.end(fs.readFileSync(path.join(__dirname, "engine-web/index.html"), "utf-8").split("star_dev=false").join("star_dev=true"));
		});

		app.get("/engine-web/:file", (req, res) => {
			res.sendFile("engine-web/" + req.params.file, { root: __dirname });
		});

		app.use("/game", (req, res) => {
			res.sendFile(req.path.substring(1), { root: process.cwd() });
		});

		const server = app.listen(8080, () => {
			console.log("Web frontend for development is now available at http://localhost:8080");
		});

		const wss = new WebSocketServer({ server, path: "/ws" });

		chokidar.watch(process.cwd(), {
			ignoreInitial: true,
			ignored: (file) => /(^|[\\/])(node_modules|\.git)([\\/]|$)/.test(path.relative(process.cwd(), file)),
			awaitWriteFinish: { stabilityThreshold: 100, pollInterval: 20 },
		}).on("change", changedFile => {
			for (const client of wss.clients) {
				if (client.readyState === WebSocket.OPEN) {
					client.send(changedFile);
				}
			}
		});
	}
} else if (process.argv[2] == "build") {
	(async () => {
		const { mod, LUA_OK, luaL_newstate, luaL_openlibs, luaL_loadstring, luaL_loadfile, lua_pushboolean, lua_pcall, lua_tostring, lua_close } = await import("libpluto");

		function json_parse_without_erroring_for_stupid_reasons(text) {
			text = text.replace(/("(?:\\.|[^"\\])*")|\/\/.*|\/\*[\s\S]*?\*\//g, (match, string) => string ?? " "); // Remove comments
			text = text.replace(/("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g, (match, string) => string ?? ""); // Remove trailing commas
			return JSON.parse(text);
		}

		// Technically, 'plutoc' output is not portable, but because all our Pluto builds use 64-bit numbers, it's all good.
		function compilePluto(source_file, out_file, { strip = false } = {}) {
			const source = "/" + path.basename(source_file);
			const L = luaL_newstate();
			try {
				luaL_openlibs(L);
				const check = (status) => {
					if (status !== LUA_OK) throw new Error(lua_tostring(L, -1));
				};
				mod.FS.writeFile(source, fs.readFileSync(source_file));
				check(luaL_loadstring(L, `
				local fn, strip = ...
				local file <close> = assert(io.open("/tmp/plutoc.out", "wb"))
				file:write(string.dump(fn, strip))
				`));
				check(luaL_loadfile(L, source));
				lua_pushboolean(L, strip ? 1 : 0);
				check(lua_pcall(L, 2, 0, 0));
				fs.writeFileSync(out_file, mod.FS.readFile("/tmp/plutoc.out"));
			} finally {
				lua_close(L);
				for (const path of [source, "/tmp/plutoc.out"]) {
					if (mod.FS.analyzePath(path).exists) mod.FS.unlink(path);
				}
			}
		}

		const game_meta = json_parse_without_erroring_for_stupid_reasons(fs.readFileSync("meta.json", "utf-8"));
		//game_meta.entrypoint ??= "main.pluto";
		//game_meta.initial_scripts ??= [game_meta.entrypoint];

		const build = process.argv[3] == "--win" ? "win-build" : "web-build";

		fs.mkdirSync(build, { recursive: true });
		fs.mkdirSync(build + "/game", { recursive: true });
		if (process.argv[3] == "--win") {
			if (!fs.existsSync(path.join(__dirname, "engine-win/engine-win.exe"))) {
				console.error(`Please run 'sun' in ${path.join(__dirname, "engine-win")} to compile the executable. Don't have sun? https://github.com/calamity-inc/Sun`);
				process.exit(1);
			}
			fs.copyFileSync(path.join(__dirname, "engine-win/engine-win.exe"), build + "/engine-win.exe");
		} else {
			fs.mkdirSync(build + "/engine-web", { recursive: true });
			let html = fs.readFileSync(path.join(__dirname, "engine-web/index.html"), "utf-8");
			//html = html.split("game_release=false").join("game_release=true");
			if (game_meta.name) {
				html = html.split("<title>Star Engine Web Frontend</title>").join(`<title>${game_meta.name}</title>`);
			}
			if (game_meta.loading_text) {
				html = html.split("Loading...").join(game_meta.loading_text);
			}
			fs.writeFileSync(build + "/index.html", html);
			compilePluto(path.join(__dirname, "engine-web/api.pluto"), build + "/engine-web/api.pluto");
			fs.copyFileSync(path.join(__dirname, "engine-web/input.js"), build + "/engine-web/input.js");
			fs.copyFileSync(path.join(__dirname, "engine-web/runtime.js"), build + "/engine-web/runtime.js");
		}
		for (const entry of fs.readdirSync(process.cwd(), { withFileTypes: true })) {
			if (entry.isFile()) {
				if (entry.name.endsWith(".pluto")) {
					compilePluto(entry.name, build + "/game/" + entry.name);
				} else if (!entry.name.endsWith(".json") || entry.name == "meta.json") {
					fs.copyFileSync(entry.name, build + "/game/" + entry.name);
				}
			} else if (entry.isDirectory()) {
				if (entry.name != "node_modules" && !entry.name.endsWith("-build")) {
					fs.cpSync(entry.name, build + "/game/" + entry.name, {recursive: true}); // TODO: Doesn't handle .pluto files in subdirectories, so they will not be compiled
				}
			}
		}
	})();
}
else
{
	console.log("Syntax: star [dev|build] [--win]");
}

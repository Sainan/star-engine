#!/usr/bin/env node

const fs = require("node:fs");
const path = require("node:path");

function json_parse_without_erroring_for_stupid_reasons(text) {
	text = text.replace(/("(?:\\.|[^"\\])*")|\/\/.*|\/\*[\s\S]*?\*\//g, (match, string) => string ?? " "); // Remove comments
	text = text.replace(/("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g, (match, string) => string ?? ""); // Remove trailing commas
	return JSON.parse(text);
}

// https://stackoverflow.com/a/7616484
const hashString = (string) => {
	let hash = 0;
	for (const char of string) {
		hash = (hash << 5) - hash + char.charCodeAt(0);
		hash |= 0;
	}
	return hash;
};

const convertStringsForWeb = async (game_meta) => {
	if (game_meta.strings_folder) {
		const lang_strings = {};
		const { mod, LUA_OK, luaL_newstate, luaL_openlibs, luaL_dofile, lua_close } = await import("libpluto");
		const L = luaL_newstate();
		luaL_openlibs(L);
		mod.FS.writeFile("cat2json.pluto", await fs.promises.readFile(path.join(__dirname, "engine/cat2json.pluto")));
		for (const file of await fs.promises.readdir(game_meta.strings_folder)) {
			if (file.endsWith(".cat.txt")) {
				mod.FS.writeFile("in.cat.txt", await fs.promises.readFile(`${game_meta.strings_folder}/${file}`));
				luaL_dofile(L, "cat2json.pluto");
				const lang = file.substring(0, file.length - 8);
				const strings = JSON.parse(mod.FS.readFile("out.json", { encoding: "utf8" }));
				lang_strings[lang] = {};
				for (const key of Object.keys(strings)) {
					let value = strings[key];
					value = value.split("<ACT_DOWN>").join("");
					value = value.split("<ACT_RIGHT>").join("");
					value = value.split("<ACT_LEFT>").join("");
					value = value.split("<ACT_UP>").join("");
					value = value.split("<LSTICK>").join("");
					value = value.split("<RSTICK>").join("");
					lang_strings[lang][key] = value;
				}
			}
		}
		lua_close(L);

		game_meta.lang_options = Object.keys(lang_strings);
		delete game_meta.strings_folder;

		const { RasterFont } = await import("./engine/rasterfont.mjs");
		const simple8_custom = new RasterFont(new Uint8Array([0,8,65,7,8,0,8,10,69,228,19,5,131,66,5,8,0,47,198,23,99,124,67,5,8,0,62,132,16,66,240,68,5,8,0,47,198,24,99,124,69,5,8,0,63,132,23,66,248,70,5,8,0,63,132,23,66,8,71,5,8,0,62,132,30,99,116,72,5,8,0,49,198,31,99,140,73,5,8,0,159,16,66,8,249,74,5,8,0,31,66,8,97,116,75,5,8,0,49,166,147,98,140,76,5,8,0,33,132,16,66,248,77,7,8,0,193,113,53,25,12,6,131,78,6,8,0,225,88,166,113,24,134,79,5,8,0,46,198,24,99,116,80,4,8,0,151,121,17,17,81,5,8,0,46,198,24,99,178,82,4,8,0,151,121,153,153,83,4,8,0,30,97,136,120,84,5,8,0,159,16,66,8,33,85,5,8,0,49,198,24,99,116,166,193,8,8,0,63,32,32,32,32,32,32,127,86,7,8,0,193,160,72,36,162,80,16,87,11,8,0,33,12,161,136,68,36,37,170,80,5,17,168,193,8,8,0,0,127,64,64,127,64,64,127,88,5,8,0,49,42,162,98,140,89,5,8,0,49,70,69,8,33,90,6,8,0,63,8,33,132,16,252,97,5,5,3,6,185,100,1,178,192,8,8,0,80,80,2,62,17,16,8,4,98,4,8,0,17,113,153,121,99,4,5,3,30,17,14,100,5,8,0,8,33,151,82,178,101,4,5,3,150,23,14,102,4,8,0,44,114,34,34,183,192,8,8,0,7,0,71,64,64,32,16,15,103,4,6,3,150,142,104,104,4,8,0,17,113,153,153,185,192,8,8,0,127,64,32,16,8,20,34,65,105,1,7,1,125,106,2,8,1,162,106,107,4,7,1,145,53,149,9,108,1,7,1,127,109,5,5,3,171,198,24,1,158,193,8,8,0,127,64,32,16,10,4,8,16,46,1,1,7,1,110,3,5,3,107,91,111,4,5,3,150,153,6,48,5,8,0,46,230,58,99,116,112,4,7,3,151,153,23,1,49,3,8,0,60,73,146,113,4,7,3,158,153,142,8,50,5,8,0,14,66,23,66,112,114,4,5,3,61,17,1,51,4,8,0,135,120,136,120,115,3,5,3,142,56,52,5,8,0,152,202,248,33,132,116,3,6,2,186,36,2,53,5,8,0,63,132,7,97,116,117,4,5,3,153,153,6,54,5,8,0,62,132,23,99,116,118,5,5,3,49,70,69,0,55,5,8,0,31,66,132,8,33,119,7,5,3,201,100,82,69,1,56,5,8,0,46,70,23,99,116,120,3,5,3,173,90,57,5,8,0,46,70,15,97,116,121,3,5,3,109,21,122,4,5,3,143,36,15,144,193,8,8,0,80,80,0,10,10,10,10,17,32,3,1,7,0,44,2,2,7,6,58,1,4,4,9,59,2,5,4,130,1,63,5,8,0,46,66,68,8,32,154,170,9,8,0,170,2,0,10,0,40,0,160,42,221,251,5,11,11,254,32,128,3,34,232,226,183,223,123,143,59,248,128,2,8,0,33,1,8,0,191,43,5,5,1,132,124,66,0,45,5,1,3,31,154,193,8,6,0,32,80,36,10,17,32,42,5,5,1,81,17,21,1,159,193,8,7,1,127,0,0,127,0,0,127,47,5,8,0,16,34,66,68,8,92,5,8,0,33,8,66,16,132,95,5,1,7,31,40,3,8,0,84,146,136,41,3,8,0,17,73,42,91,3,8,0,79,146,228,173,193,8,8,0,127,65,65,65,65,65,65,127,93,3,8,0,39,73,242,39,1,8,0,6,38,7,8,0,134,68,194,144,140,69,220,64,8,9,0,60,66,153,161,185,165,89,2,124,162,192,8,8,0,127,32,20,12,4,4,2,1,161,192,6,5,3,31,228,8,1,164,192,7,8,0,32,8,67,145,64,32,16,163,192,5,5,3,136,152,66,0,166,192,8,8,0,8,127,65,64,64,32,16,8,165,192,4,5,3,114,69,2,168,192,8,8,0,127,8,8,8,8,8,8,127,167,192,6,5,3,31,65,16,31,170,192,8,8,0,16,127,16,24,20,18,17,8,169,192,6,5,3,200,199,40,9,179,193,8,8,0,7,0,64,64,64,32,16,15,171,192,8,8,0,4,127,68,68,68,68,66,49,172,192,8,8,0,80,80,2,31,18,18,18,9,173,192,8,8,0,8,62,8,127,8,8,8,8,174,192,8,8,0,80,80,2,7,2,7,2,2,175,192,8,8,0,2,126,66,65,64,32,16,8,176,192,8,8,0,80,80,2,30,17,16,8,4,177,192,8,8,0,2,126,34,33,32,16,8,4,179,192,8,8,0,127,64,64,64,64,64,64,127,180,192,8,8,0,80,80,0,15,8,8,8,15,181,192,7,8,0,18,201,79,34,145,32,8,182,192,8,8,0,80,80,10,31,10,10,8,4,184,192,8,8,0,80,80,7,32,39,32,16,15,186,192,8,8,0,80,80,0,31,8,4,10,17,187,192,8,8,0,2,127,66,34,18,2,2,126,188,192,8,8,0,80,80,2,31,18,10,2,30,189,192,8,8,0,65,65,65,64,64,32,16,15,190,192,8,8,0,80,80,1,33,33,32,16,15,191,192,8,8,0,2,126,66,73,80,32,80,8,128,193,8,8,0,80,80,2,14,9,10,4,10,129,193,8,8,0,127,8,127,8,8,8,4,2,130,193,9,8,0,160,64,125,32,240,129,0,1,1,132,193,8,8,0,69,69,69,64,64,32,16,15,133,193,8,8,0,80,80,5,37,37,32,16,15,131,193,6,5,3,69,5,65,15,134,193,8,8,0,62,0,127,8,8,8,8,4,135,193,9,8,0,160,64,125,32,240,129,0,1,1,136,193,5,8,0,33,140,146,66,8,137,193,6,8,0,105,58,20,73,16,4,138,193,8,8,0,8,8,127,8,8,8,4,2,139,193,8,8,0,0,0,62,0,0,127,0,0,140,193,8,8,0,127,64,64,68,40,16,40,68,141,193,8,8,0,8,127,32,16,8,28,42,73,142,193,7,8,0,32,16,4,130,32,8,2,143,193,8,8,0,20,20,20,20,20,20,34,65,145,193,8,8,0,32,80,32,10,10,10,10,17,146,193,7,8,0,129,64,232,19,8,4,126,147,193,8,8,0,80,80,1,17,15,1,1,31,148,193,8,8,0,32,80,33,9,7,1,1,31,149,193,8,8,0,127,64,64,64,32,16,8,4,150,193,8,8,0,80,80,0,15,8,8,4,2,151,193,8,8,0,32,80,32,15,8,8,4,2,152,193,7,4,2,4,69,4,4,153,193,8,6,0,80,80,4,10,17,32,155,193,8,8,0,8,8,127,8,42,73,8,8,156,193,8,8,0,80,80,4,4,31,4,21,21,157,193,8,8,0,64,160,68,4,31,4,21,21,160,193,8,8,0,8,8,4,4,18,34,127,64,161,193,8,8,0,64,64,68,40,16,40,68,3,162,193,8,8,0,62,8,127,8,8,8,8,120,164,193,8,8,0,2,127,66,34,18,2,2,2,163,193,5,8,0,0,128,240,82,9,165,193,5,4,4,135,144,7,167,193,4,5,3,71,71,7,169,193,8,8,0,62,0,127,64,64,32,16,8,170,193,5,8,0,41,165,148,16,17,171,193,8,8,0,20,20,20,20,20,84,82,49,172,193,8,8,0,1,1,1,65,33,17,9,7,175,193,8,8,0,127,65,65,64,64,32,16,8,178,193,8,8,0,127,64,127,64,64,32,16,8,188,193,7,1,3,63,187,193,6,2,3,12,3,192,252,4,9,9,0,16,80,64,16,84,84,16,4,28,16,0,193,252,4,9,9,0,16,80,64,16,84,92,16,4,20,16,0,194,252,4,9,9,0,16,80,64,16,116,84,16,4,20,16,0,195,252,4,9,9,0,16,112,64,16,84,84,16,4,20,16,0,196,252,4,9,9,0,124,4,37,76,152,48,97,78,65,124,0,197,252,4,9,9,0,124,4,101,76,153,49,101,74,65,124,0]));
		for (const lang of game_meta.lang_options) {
			await fs.promises.mkdir(`.generated/${lang}`, { recursive: true });
			const lang_manifest = {};
			for (const [key, value] of Object.entries(lang_strings[lang])) {
				const hash = hashString(value);
				const { width, height } = simple8_custom.measure(value);
				lang_manifest[key] = [width, height, hash];
				if (!fs.existsSync(`.generated/${lang}/${hash}.png`)) {
					const png = await simple8_custom.renderPNG(value, { color: [255, 255, 255, 255] });
					await fs.promises.writeFile(`.generated/${lang}/${hash}.png`, png);
				}
			}
			await fs.promises.writeFile(`.generated/${lang}.json`, JSON.stringify(lang_manifest));
		}
	}

	// Already applied to html, no need to waste bytes in meta.json for web build
	delete game_meta.name;
	delete game_meta.loading_text;
};

const getHtml = (game_meta) => {
	let html = fs.readFileSync(path.join(__dirname, "engine-web/index.html"), "utf-8");
	if (game_meta.name) {
		html = html.split("<title>Star Engine Web Frontend</title>").join(`<title>${game_meta.name}</title>`);
	}
	if (game_meta.loading_text) {
		html = html.split("Loading...").join(game_meta.loading_text);
	}
	return html;
};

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
			const game_meta = json_parse_without_erroring_for_stupid_reasons(fs.readFileSync("meta.json", "utf-8"));
			let html = getHtml(game_meta);
			html = html.split("star_dev=false").join("star_dev=true");
			res.end(html);
		});

		app.get("/engine-web/:file", (req, res) => {
			res.sendFile("engine-web/" + req.params.file, { root: __dirname });
		});

		const game_router = new express.Router();

		game_router.get("/meta.json", async (req, res) => {
			const game_meta = json_parse_without_erroring_for_stupid_reasons(fs.readFileSync("meta.json", "utf-8"));
			await convertStringsForWeb(game_meta);
			res.json(game_meta);
		});

		game_router.use((req, res) => {
			res.sendFile(req.path.substring(1), { root: process.cwd() });
		});

		app.use("/game", game_router);

		app.use("/generated", (req, res) => {
			res.sendFile(req.path.substring(1), { root: path.join(process.cwd(), ".generated") });
		});

		const server = app.listen(8080, () => {
			console.log("Web frontend for development is now available at http://localhost:8080");
		});

		const wss = new WebSocketServer({ server, path: "/ws" });

		chokidar.watch(process.cwd(), {
			ignoreInitial: true,
			ignored: (file) => /(^|[\\/])(node_modules|\.git|\.generated)([\\/]|$)/.test(path.relative(process.cwd(), file)),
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
			fs.writeFileSync(build + "/index.html", getHtml(game_meta));
			compilePluto(path.join(__dirname, "engine-web/api.pluto"), build + "/engine-web/api.pluto");
			fs.copyFileSync(path.join(__dirname, "engine-web/input.js"), build + "/engine-web/input.js");
			fs.copyFileSync(path.join(__dirname, "engine-web/runtime.js"), build + "/engine-web/runtime.js");
			await convertStringsForWeb(game_meta);
		}
		fs.writeFileSync(build + "/game/meta.json", JSON.stringify(game_meta));
		for (const entry of fs.readdirSync(process.cwd(), { withFileTypes: true })) {
			if (entry.isFile()) {
				if (entry.name.endsWith(".pluto")) {
					compilePluto(entry.name, build + "/game/" + entry.name);
				} else if (!entry.name.endsWith(".json")) {
					fs.copyFileSync(entry.name, build + "/game/" + entry.name);
				}
			} else if (entry.isDirectory()) {
				if (entry.name == ".generated") {
					fs.cpSync(entry.name, build + "/generated", { recursive: true });
				} else if (!entry.name.startsWith(".") && entry.name != "node_modules" && !entry.name.endsWith("-build")) {
					fs.cpSync(entry.name, build + "/game/" + entry.name, { recursive: true }); // TODO: Doesn't handle .pluto files in subdirectories, so they will not be compiled
				}
			}
		}
	})();
}
else
{
	console.log("Syntax: star [dev|build] [--win]");
}

document.addEventListener('DOMContentLoaded', () => {
	// ── Auto-update detection ──────────────────────────────────────
	// On each load, check if a new Nova version exists by fetching info.json.
	// If the version differs from what was last seen, nudge the user to reload.
	// This NEVER wipes localStorage (saves, bookmarks, favs, etc).
	// Browser caches and SW caches for Nova assets are cleared silently.
	(function checkForUpdate() {
		const CURRENT = '2.3.0';
		fetch('/info.json?_=' + Date.now(), { cache: 'no-store' })
			.then(r => r.json())
			.then(function(info) {
				const latest = info.version || CURRENT;
				const lastSeen = localStorage.getItem('nova_last_seen_version');

				if (latest === CURRENT && lastSeen === CURRENT) return; // all good
				if (latest === CURRENT) {
					// We're on the right version, just stamp it
					localStorage.setItem('nova_last_seen_version', CURRENT);
					return;
				}

				// A newer version is available on the server
				// Silently clear Nova's own caches (not site cookies/data)
				if ('caches' in window) {
					caches.keys().then(function(names) {
						names.forEach(function(name) {
							if (name.indexOf('scramjet') !== -1 || name.indexOf('nova') !== -1) {
								caches.delete(name);
							}
						});
					}).catch(function(){});
				}

				// Update SW silently
				if (navigator.serviceWorker) {
					navigator.serviceWorker.getRegistrations().then(function(regs) {
						regs.forEach(function(reg) { reg.update(); });
					}).catch(function(){});
				}

				// Newer version available — the index.html version script handles
				// the actual reload automatically on next page visit.
				// Just stamp so we don't keep re-checking this session.
				localStorage.setItem('nova_last_seen_version', latest);
			})
			.catch(function() {}); // silently ignore network errors
	})();

	// ── Shared state ───────────────────────────────────────────────
	const urlBar   = document.getElementById("url-bar");
	const loading  = document.getElementById("loading");
	const searchIn = document.getElementById("search-input");
	let _frame = null, _pendingNav = null;

	// ── SVG Icon helpers ───────────────────────────────────────────
	const SVG = {
		star: `<svg width="12" height="12" viewBox="0 0 24 24" fill="#fbbf24" stroke="#fbbf24" stroke-width="1"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`,
		starOutline: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`,
		edit: `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`,
		trash: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/></svg>`,
		close: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
		warning: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
		link: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>`,
		plus: `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
		controller: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 12h4"/><path d="M8 10v4"/><circle cx="16" cy="10" r="1" fill="currentColor" stroke="none"/><circle cx="18" cy="12" r="1" fill="currentColor" stroke="none"/></svg>`,
		clock: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`,
		download: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
		upload: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`,
		clear: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M9 6V4h6v2"/></svg>`,
	};

	// ── Toast ──────────────────────────────────────────────────────
	function toast(msg, duration = 2800) {
		const el = document.createElement("div");
		el.className = "toast";
		el.textContent = msg;
		document.getElementById("toast-container").appendChild(el);
		setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 350); }, duration);
	}

	// ── Theme ──────────────────────────────────────────────────────
	function applyTheme(t) {
		document.documentElement.setAttribute("data-theme", t);
		localStorage.setItem("nova_theme", t);
		document.querySelectorAll(".theme-opt").forEach(b => b.classList.toggle("active", b.dataset.themeVal === t));
	}
	applyTheme(localStorage.getItem("nova_theme") || "dark");
	document.querySelectorAll(".theme-opt").forEach(b => b.addEventListener("click", () => applyTheme(b.dataset.themeVal)));

	// ── What's New ─────────────────────────────────────────────────
	fetch("/whats-new.json")
		.then(r => r.json())
		.then(wn => {
			if (localStorage.getItem("nova_seen_version") === wn.version) return;
			document.querySelector(".wn-title").textContent = wn.title;
			const list = document.querySelector(".wn-list");
			list.innerHTML = "";
			wn.items.forEach(item => {
				const li = document.createElement("li");
				li.innerHTML = `<span class="icon">${item.icon}</span><span>${item.text}</span>`;
				list.appendChild(li);
			});
			document.getElementById("whats-new-overlay").classList.remove("hidden");
			document.getElementById("wn-close-btn").addEventListener("click", () => {
				localStorage.setItem("nova_seen_version", wn.version);
				document.getElementById("whats-new-overlay").classList.add("hidden");
			});
		})
		.catch(() => {});

	// ── URL helper ─────────────────────────────────────────────────
	const SEARCH_ENGINE = localStorage.getItem("nova_search_engine") || "startpage";
	const SEARCH_URLS = {
		startpage: q => "https://www.startpage.com/search?q=" + encodeURIComponent(q),
		ddg:     q => "https://duckduckgo.com/?q=" + encodeURIComponent(q) + "&ia=web&origin=funnel_home_website&t=h_&chip-select=search",
		bing:    q => "https://www.bing.com/search?q=" + encodeURIComponent(q),
		google:  q => "https://www.google.com/search?q=" + encodeURIComponent(q),
		brave:   q => "https://search.brave.com/search?q=" + encodeURIComponent(q),
	};

	function resolveURL(input) {
		input = input.trim();
		if (!input) return null;
		if (/^https?:\/\//i.test(input)) return input;
		if (/^([a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}([\/?#].*)?$/.test(input) && !input.includes(" ")) return "https://" + input;
		const builder = SEARCH_URLS[SEARCH_ENGINE] || SEARCH_URLS.startpage;
		return builder(input);
	}

	// ── Page order (for directional transitions) ──────────────────
	const PAGE_ORDER = ["home","browser","games","apps","settings"];
	let _currentPage = "home";

	// ── Page switcher ──────────────────────────────────────────────
	function switchPage(name) {
		if (name === _currentPage) return;

		const fromIdx = PAGE_ORDER.indexOf(_currentPage);
		const toIdx   = PAGE_ORDER.indexOf(name);
		const goRight = toIdx > fromIdx;

		const exitClass  = goRight ? "pg-exit-left"  : "pg-exit-right";
		const enterClass = goRight ? "pg-enter-right" : "pg-enter-left";

		const fromPage = document.getElementById("page-" + _currentPage);
		if (fromPage) {
			fromPage.classList.remove("active");
			fromPage.classList.add(exitClass);
			fromPage.addEventListener("animationend", function cleanup() {
				fromPage.classList.remove(exitClass);
				fromPage.removeEventListener("animationend", cleanup);
			});
		}

		const toPage = document.getElementById("page-" + name);
		if (toPage) {
			toPage.classList.add(enterClass);
			toPage.classList.add("active");
			toPage.addEventListener("animationend", function cleanup() {
				toPage.classList.remove(enterClass);
				toPage.removeEventListener("animationend", cleanup);
			});
		}

		document.querySelectorAll(".nav-tab").forEach(x => x.classList.toggle("active", x.dataset.page === name));

		_currentPage = name;

		if (name === "home") {
			const inner = document.querySelector(".home-inner");
			inner.classList.remove("animate");
			requestAnimationFrame(() => requestAnimationFrame(() => inner.classList.add("animate")));
		}
		if (name === "games") { maybeLoadGames(); renderGamesRecents(); }
		if (name === "apps")  maybeLoadApps();
		if (name === "browser") { renderBookmarksRow("browser-bookmarks-row"); }

		document.dispatchEvent(new CustomEvent("nova:page-change", { detail: { page: name } }));
	}

	document.querySelectorAll(".nav-tab").forEach(t => t.addEventListener("click", () => switchPage(t.dataset.page)));
	requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector(".home-inner").classList.add("animate")));

	// ── navigate() ────────────────────────────────────────────────
	function navigate(url) {
		const r = resolveURL(url);
		if (!r) return;
		switchPage("browser");
		urlBar.value = r;
		searchIn.value = "";
		if (_frame) { _frame.go(r); }
		else { _pendingNav = r; }
	}
	window.goTo = navigate;

	// ── Search + URL bar ───────────────────────────────────────────
	searchIn.addEventListener("keydown", e => { if (e.key === "Enter") { navigate(searchIn.value); searchIn.blur(); } });
	document.getElementById("go-btn").addEventListener("click", () => navigate(searchIn.value));

	// ── Home Tags ────────────────────────────────────────────────────
	(function renderHomeTags() {
		const container = document.getElementById('home-tags');
		if (!container) return;
		const tags = [
			{ label: 'Games',       url: null, page: 'games' },
			{ label: 'DuckDuckGo',  url: 'https://duckduckgo.com' },
			{ label: 'YouTube',     url: 'https://youtube.com' },
			{ label: 'Apps',        url: null, page: 'apps' },
			{ label: 'Discord',     url: 'https://discord.com' },
			{ label: 'Reddit',      url: 'https://reddit.com' },
			{ label: 'Spotify',     url: 'https://spotify.com' },
			{ label: 'GitHub',      url: 'https://github.com' },
		];
		tags.forEach(t => {
			const el = document.createElement('button');
			el.className = 'home-tag';
			el.textContent = t.label;
			el.addEventListener('click', () => {
				if (t.page) { switchPage(t.page); }
				else { navigate(t.url); }
			});
			container.appendChild(el);
		});
	})();

	// ── About Blank Mode ───────────────────────────────────────────
	const abToggle = document.getElementById("ab-mode-toggle");
	const AB_KEY = "nova_ab_mode";

	abToggle.checked = localStorage.getItem(AB_KEY) === "1";

	(function maybeOpenAB() {
		if (localStorage.getItem(AB_KEY) !== "1") return;
		if (location.protocol === "blob:" || window.parent !== window) return;

		const base = location.href.split("?")[0];
		const html =
			'<!doctype html><html><head>' +
			'<title>New Tab</title>' +
			'<style>' +
			'*{margin:0;padding:0;box-sizing:border-box}' +
			'html,body{width:100%;height:100%;overflow:hidden;background:#000}' +
			'iframe{position:fixed;inset:0;width:100%;height:100%;border:none}' +
			'</style></head><body>' +
			'<iframe src="' + base + '" allowfullscreen></iframe>' +
			'</body></html>';

		const w = window.open('about:blank', '_blank');
		if (w) {
			w.document.open();
			w.document.write(html);
			w.document.close();
			window.location.replace("https://classroom.google.com");
		}
	})();

	abToggle.addEventListener("change", () => {
		const isOn = abToggle.checked;
		localStorage.setItem(AB_KEY, isOn ? "1" : "0");
		if (isOn) {
			toast("About Blank ON — takes effect on next refresh");
		} else {
			toast("About Blank OFF — takes effect on next refresh");
		}
	});

	// ── Homepage setting ───────────────────────────────────────────
	const homepageInput = document.getElementById("homepage-input");
	homepageInput.value = localStorage.getItem("nova_homepage") || "";
	homepageInput.addEventListener("change", () => {
		const val = homepageInput.value.trim();
		if (val) { localStorage.setItem("nova_homepage", val); toast("Homepage saved"); }
	});

	// ── Search engine selector ─────────────────────────────────────
	(function initSearchEnginePicker() {
		const container = document.getElementById("search-engine-picker");
		if (!container) return;
		const engines = [
			{ id: "startpage", label: "Startpage ✓" },
			{ id: "ddg",    label: "DuckDuckGo"  },
			{ id: "bing",   label: "Bing"        },
			{ id: "brave",  label: "Brave"       },
			{ id: "google", label: "Google"      },
		];
		const current = localStorage.getItem("nova_search_engine") || "startpage";
		container.innerHTML = "";
		engines.forEach(e => {
			const btn = document.createElement("button");
			btn.className = "se-btn" + (e.id === current ? " active" : "");
			btn.textContent = e.label;
			btn.title = e.id === "google"     ? "Google may show CAPTCHA through proxy"
			          : e.id === "bing"       ? "Bing may not render correctly through proxy"
			          : e.id === "startpage"  ? "Startpage — private Google results, proxy-friendly"
			          : "";
			btn.addEventListener("click", () => {
				localStorage.setItem("nova_search_engine", e.id); window.location.reload();
				container.querySelectorAll(".se-btn").forEach(b => b.classList.remove("active"));
				btn.classList.add("active");
				toast("Search engine: " + e.label);
			});
			container.appendChild(btn);
		});
	})();

	// ── Panic key ──────────────────────────────────────────────────
	let panicKey = localStorage.getItem("nova_panic_key") || "p";
	let panicURL = localStorage.getItem("nova_panic_url") || "https://classroom.google.com";
	const keyDisplay    = document.getElementById("key-display");
	const keyChangeBtn  = document.getElementById("key-change-btn");
	const panicURLInput = document.getElementById("panic-url-input");
	keyDisplay.textContent = panicKey.toUpperCase();
	panicURLInput.value = panicURL;
	panicURLInput.addEventListener("change", () => {
		const val = panicURLInput.value.trim();
		if (val) { panicURL = val; localStorage.setItem("nova_panic_url", val); toast("Panic URL saved"); }
	});
	let listening = false;
	keyChangeBtn.addEventListener("click", () => {
		listening = true;
		keyChangeBtn.textContent = "Press a key...";
		keyChangeBtn.classList.add("listening");
	});
	document.addEventListener("keydown", e => {
		if (!listening) return;
		listening = false;
		panicKey = e.key.toLowerCase();
		localStorage.setItem("nova_panic_key", panicKey);
		keyDisplay.textContent = panicKey.toUpperCase();
		keyChangeBtn.textContent = "Change";
		keyChangeBtn.classList.remove("listening");
		toast("Panic key set to: " + panicKey.toUpperCase());
	});
	document.addEventListener("keydown", e => {
		if (!listening && e.key.toLowerCase() === panicKey) {
			window.location.href = panicURL;
		}
	});

	// ── Panic button ──────────────────────────────────────────────
	document.getElementById("panic-btn").addEventListener("click", () => {
		window.location.href = panicURL;
	});

	// ── Favicon resolution helpers ──────────────────────────────────
	// Priority: 1) website favicon (google s2)  2) local media icons  3) emoji/SVG fallback
	const _LOCAL_ICONS = ["1.webp","1v1-lol.webp","2048.webp","2D-Rocket-League.webp","3slices.webp","60-second-burger-run.webp","8ball.webp","ADR.webp","BFM.webp","BP.webp","C2048.webp","DOOM.webp","FM.png","FNAF2.webp","FNAF3.webp","FNAFWeb.webp","MW.png","N64.webp","NGON.webp","OR.webp","PS2.webp","SF.webp","SMB.webp","SVI.webp","Stickwar.png","W3Schools.webp","aa.webp","acww.webp","addictinggames.webp","adventure-capitalist.webp","agario.webp","ageofwar.webp","akinator.webp","amazon-luna.webp","amazon.webp","android.webp","antwario.webp","apex.webp","aptoide.webp","arrasio.webp","bakeria.webp","banditrip.webp","basket-bros.webp","basketball-legends.webp","basketball-stars.webp","biggiecheese.webp","bigtowertinysquare.webp","bitlife.webp","bl.webp","bloonstd.webp","bloonstd2.webp","bloxd-io.webp","book2.webp","br.webp","braintest.webp","braintest2.webp","braintest3.webp","btd4.webp","buckshotroulette.webp","build-now.webp","burritobison.webp","buzzfeed.webp","candybox.webp","candyjump.webp","canva.webp","cat-ninja.webp","celeste.webp","characterai.webp","chatgpt.webp","chess.webp","cl.jpg","clickerheros.webp","cluster-rush.webp","cn.png","cookieclicker.webp","cookierunkingdom.webp","cookingmama.jpg","coolmath.webp","cr.webp","crazy.webp","cryzen.webp","cs16.webp","csgoparkour.webp","cupcakeria.webp","custom.webp","da.webp","db.webp","dc.jpg","deadshot.webp","deal-or-no-deal.webp","deeeepio.webp","deepest-sword.webp","diep.webp","digdigio.webp","dl4.webp","dm.webp","doge-miner-1.webp","doodlejump.webp","doom2.webp","dreader.webp","drift-hunters.webp","ds.webp","duckduckgo.webp","ducklife.webp","dynast-io.webp","earntodie2012part2.webp","easports-fcmobile24.webp","easports-ufc.webp","ep.png","espn.webp","evadesio.webp","evio.webp","fallout2.webp","fancade.jpg","fancypantsadventures.webp","fancypantsadventures2.webp","feedvid.webp","fifa.webp","fireboy-watergirl-crystal-temple.webp","fireboy-watergirl-forest-temple.webp","fireboy-watergirl-ice-temple.webp","fireboy-watergirl-light-temple.webp","fireboy-watergirl-wind-temple.webp","fishtank.webp","flappybird.webp","fortnite.webp","fps.webp","fr.webp","frenchbread.webp","furryracing.webp","geometry-dash.webp","getaway-shootout.webp","github.webp","globle.webp","google.webp","googlebaseball.webp","googlefeud.webp","gpt.jpg","gunmayhem.webp","gween.webp","hackertv.webp","happywheels.webp","help_center_googlefonts.png","henry-stickmin-completing-the-mission.webp","hill-climb-racing.webp","hobo.webp","holyscroller.webp","hulk.webp","idlebreakout.webp","interland.webp","ironsnout.webp","johnnyupgrade.webp","johnnyupgrade2.webp","just-fall-lol.webp","kahoot.webp","kangaroo.webp","kart.webp","keepyuppy.webp","kewpop.webp","kinemaster.webp","king-of-thieves.webp","kour-io.webp","learn.webp","lego.webp","letterle.webp","little-alchemy.webp","little-big-snake.webp","lolbeans.webp","lordz.webp","lordz2.webp","lostball.webp","magnet-balls.webp","mariokartds.jpg","mc.webp","medieval-rampage.webp","minesweeper.webp","minecraft.webp","mineclicker.webp","minigolf.webp","miniroyale.webp","monkey-mart.webp","monkeylad.webp","monkeytype.webp","motox3m.webp","motox3m2.webp","motox3m3.webp","motox3m4.webp","motox3m-spooky-land.webp","motox3m-winter.webp","ms.webp","mtt.webp","mygrounds.webp","mznk.webp","neon-war.webp","ng.jpg","nitro-type.webp","nope.webp","nu.webp","nugget.webp","oavo.webp","obtainium.webp","omegle.webp","openttd.webp","orion-sandbox-enhanced.webp","ovo.webp","pac-man.webp","papa-louie.webp","papas-bakeria.webp","papas-burgeria.webp","papas-cupcakeria.webp","papas-freezeria.webp","papas-pastaria.webp","papas-pizzeria.webp","papas-sushiria.webp","papas-taco-mia.webp","papas-wingeria.webp","parkour-block-3d.webp","parkourgrandprix.webp","ph.webp","pizza.webp","pj.webp","planetnine.webp","plazma-burst-2.webp","plaxbox.webp","polytrack.webp","popcat.webp","popit.webp","portal2d.webp","qb.jpg","reddit.webp","request.webp","rickroll.webp","riddle-school.webp","rivet-fight.webp","roadfury.webp","rooftop-snipers.webp","rr.webp","running-fred.webp","rushhour.webp","sandboxels.webp","sandtrix.webp","scp-containment-breach.webp","sd.webp","shell-shockers.webp","shovelknight.webp","simon.webp","sketchful.webp","slap-it.webp","slither-io.webp","slope.webp","smash-karts.webp","snakeio.webp","solitaire.webp","sorttheteams.webp","sp.webp","space-invaders.webp","spacebar-clicker.webp","spacedrift.webp","spaceflightsimulatorrebuilt.webp","sploop.webp","spotify.webp","squarebird.webp","stardew.webp","steam.webp","stickfight.webp","stickman-hook.webp","strands.webp","stunt-simulator.webp","stumble-guys.webp","subway-surfers.webp","super-mario-3d.webp","super-mario-flash.webp","super-mario-flash-2.webp","super-smash-flash.webp","super-smash-flash-2.webp","supermariobros3.webp","surviv-io.webp","sussus.webp","swoop.webp","tabletennis.webp","td4.webp","tetris.webp","theblindguardian.webp","tinywars.webp","tnt.webp","toon-blast.webp","tower-of-hell.webp","trackmania.webp","twitch.webp","twitter.webp","typer-shark.webp","vectorrace.webp","vr.webp","wakfu.webp","warbrokers.webp","warehouse-51.webp","werenotalone.webp","wiki.webp","wordle.webp","worlds-hardest-game.webp","xm.webp","yamee.webp","youtube.webp","zombotron.webp","zombotron2.webp","zombotron3.webp","zombotron4.webp"];
	const _LOCAL_ICON_MAP = Object.fromEntries(_LOCAL_ICONS.map(f => [f.replace(/\.[^.]+$/, "").toLowerCase(), f]));

	function getLocalIcon(url) {
		try {
			const hostname = new URL(url).hostname;
			const parts = hostname.replace(/^www\./, "").split(".");
			const candidates = [
				parts.join("."),
				parts.slice(0,-1).join("."),
				parts[0],
			];
			for (const c of candidates) {
				const key = c.toLowerCase();
				if (_LOCAL_ICON_MAP[key]) return `/assets/media/icons/${_LOCAL_ICON_MAP[key]}`;
			}
		} catch {}
		return null;
	}

	function getFaviconSrc(url) {
		try {
			const hostname = new URL(url).hostname;
			return hostname ? `https://www.google.com/s2/favicons?sz=32&domain=${hostname}` : null;
		} catch { return null; }
	}

	// Renders bookmark icon: 1) website favicon  2) local app icon  3) link SVG
	// For quick links: favicon comes FIRST (real site icon), then local, then SVG fallback
	function makeIconEl(bm, className) {
		const faviconSrc = getFaviconSrc(bm.url);
		const localSrc   = getLocalIcon(bm.url);

		const svgFallback = document.createElement("span");
		svgFallback.className = className;
		svgFallback.innerHTML = SVG.link;
		svgFallback.style.display = "flex";
		svgFallback.style.alignItems = "center";
		svgFallback.style.justifyContent = "center";
		svgFallback.style.opacity = "0.55";

		if (faviconSrc) {
			// Try favicon first
			const img = document.createElement("img");
			img.className = className;
			img.src = faviconSrc;
			img.onerror = () => {
				if (localSrc) {
					const img2 = document.createElement("img");
					img2.className = className;
					img2.src = localSrc;
					img2.onerror = () => { img2.replaceWith(svgFallback.cloneNode(true)); };
					img.replaceWith(img2);
				} else {
					img.replaceWith(svgFallback.cloneNode(true));
				}
			};
			return img;
		} else if (localSrc) {
			const img = document.createElement("img");
			img.className = className;
			img.src = localSrc;
			img.onerror = () => { img.replaceWith(svgFallback.cloneNode(true)); };
			return img;
		} else {
			return svgFallback.cloneNode(true);
		}
	}

	// ── Bookmarks / Quick Links ────────────────────────────────────
	const BM_KEY = "nova_bookmarks";
	const DEFAULT_BOOKMARKS = [
		{ name:"YouTube",  url:"https://www.youtube.com"  },
		{ name:"Reddit",   url:"https://www.reddit.com"   },
		{ name:"Twitch",   url:"https://www.twitch.tv"    },
		{ name:"GitHub",   url:"https://github.com"       },
	];

	function getBookmarks() {
		try {
			const raw = localStorage.getItem(BM_KEY);
			return raw ? JSON.parse(raw) : DEFAULT_BOOKMARKS;
		} catch { return DEFAULT_BOOKMARKS; }
	}
	function saveBookmarks(list) { localStorage.setItem(BM_KEY, JSON.stringify(list)); }

	function renderBookmarksRow(rowId) {
		const row = document.getElementById(rowId || "bookmarks-row");
		if (!row) return;
		const bms = getBookmarks();
		row.innerHTML = "";
		bms.forEach(bm => {
			const chip = document.createElement("button");
			chip.className = "bookmark-chip";
			const iconEl = makeIconEl(bm, "bookmark-chip-icon");
			const label = document.createElement("span");
			label.className = "bookmark-chip-label";
			label.textContent = bm.name;
			chip.appendChild(iconEl);
			chip.appendChild(label);
			chip.addEventListener("click", () => goTo(bm.url));
			row.appendChild(chip);
		});
		// Add chip
		const addChip = document.createElement("button");
		addChip.className = "bookmark-add-chip";
		addChip.innerHTML = SVG.plus + `<span>Add</span>`;
		addChip.addEventListener("click", openBookmarksModal);
		row.appendChild(addChip);
	}

	// Modal
	function openBookmarksModal() {
		renderBmList();
		document.getElementById("bookmarks-modal").classList.remove("hidden");
		document.getElementById("bm-name-input").focus();
	}
	function closeBookmarksModal() {
		document.getElementById("bookmarks-modal").classList.add("hidden");
		document.getElementById("bm-name-input").value = "";
		document.getElementById("bm-url-input").value = "";
		renderBookmarksRow("bookmarks-row");
		renderBookmarksRow("browser-bookmarks-row");
	}

	function renderBmList() {
		const list = document.getElementById("bm-list");
		const bms = getBookmarks();
		list.innerHTML = "";
		if (!bms.length) {
			list.innerHTML = '<div class="bm-empty">No quick links yet</div>';
			return;
		}
		bms.forEach((bm, i) => {
			const item = document.createElement("div");
			item.className = "bm-item";
			const iconEl = makeIconEl(bm, "bm-item-icon");
			const info = document.createElement("div");
			info.className = "bm-item-info";
			info.innerHTML = `<div class="bm-item-name">${bm.name}</div><div class="bm-item-url">${bm.url}</div>`;
			const delBtn = document.createElement("button");
			delBtn.className = "bm-del";
			delBtn.title = "Remove";
			delBtn.innerHTML = SVG.trash;
			delBtn.addEventListener("click", () => {
				const bms2 = getBookmarks();
				bms2.splice(i, 1);
				saveBookmarks(bms2);
				renderBmList();
				renderBookmarksRow("bookmarks-row");
				renderBookmarksRow("browser-bookmarks-row");
			});
			item.appendChild(iconEl);
			item.appendChild(info);
			item.appendChild(delBtn);
			list.appendChild(item);
		});
	}

	document.getElementById("bookmarks-edit-btn").addEventListener("click", openBookmarksModal);
	document.getElementById("bm-close-btn").addEventListener("click", closeBookmarksModal);
	document.getElementById("bm-done-btn").addEventListener("click", closeBookmarksModal);
	document.getElementById("bookmarks-modal").addEventListener("click", e => {
		if (e.target === document.getElementById("bookmarks-modal")) closeBookmarksModal();
	});

	const browserQlEditBtn = document.getElementById("browser-ql-edit-btn");
	if (browserQlEditBtn) browserQlEditBtn.addEventListener("click", openBookmarksModal);

	// ── Browser Bookmark Button ────────────────────────────────────
	// Saves the currently loaded page as a Quick Link
	const browserBookmarkBtn = document.getElementById("browser-bookmark-btn");
	if (browserBookmarkBtn) {
		// Tooltip element
		const tip = document.createElement("span");
		tip.className = "bm-tooltip";
		tip.textContent = "Bookmark page";
		browserBookmarkBtn.appendChild(tip);

		browserBookmarkBtn.addEventListener("click", () => {
			const currentUrl = urlBar.value.trim();
			if (!currentUrl || !currentUrl.startsWith("http")) {
				toast("No page loaded to bookmark");
				return;
			}
			// Extract a name from the URL hostname
			let name = currentUrl;
			try {
				name = new URL(currentUrl).hostname.replace(/^www\./, "");
				// Capitalize first letter
				name = name.split(".")[0];
				name = name.charAt(0).toUpperCase() + name.slice(1);
			} catch {}
			const bms = getBookmarks();
			// Check if already bookmarked
			if (bms.some(b => b.url === currentUrl)) {
				toast("Already in Quick Links");
				browserBookmarkBtn.classList.add("saved");
				return;
			}
			bms.push({ name, url: currentUrl });
			saveBookmarks(bms);
			renderBookmarksRow("bookmarks-row");
			renderBookmarksRow("browser-bookmarks-row");
			toast("Added \"" + name + "\" to Quick Links");
			browserBookmarkBtn.classList.add("saved");
			tip.textContent = "Bookmarked!";
			setTimeout(() => {
				browserBookmarkBtn.classList.remove("saved");
				tip.textContent = "Bookmark page";
			}, 2500);
		});

		// Update bookmark button state when URL changes
		function updateBookmarkState() {
			const currentUrl = urlBar.value.trim();
			const bms = getBookmarks();
			if (bms.some(b => b.url === currentUrl)) {
				browserBookmarkBtn.classList.add("saved");
				tip.textContent = "Already bookmarked";
			} else {
				browserBookmarkBtn.classList.remove("saved");
				tip.textContent = "Bookmark page";
			}
		}
		urlBar.addEventListener("input", updateBookmarkState);
		// Hook into frame load to update state
		const _origNavigate = navigate;
		// Re-check after navigation
		document.addEventListener("nova:page-change", () => {
			setTimeout(updateBookmarkState, 500);
		});
	}

	document.getElementById("bm-add-btn").addEventListener("click", () => {
		const nameIn = document.getElementById("bm-name-input");
		const urlIn  = document.getElementById("bm-url-input");
		const name = nameIn.value.trim();
		const rawUrl = urlIn.value.trim();
		if (!name || !rawUrl) { toast("Enter a name and URL"); return; }
		const url = rawUrl.startsWith("http") ? rawUrl : "https://" + rawUrl;
		const bms = getBookmarks();
		bms.push({ name, url });
		saveBookmarks(bms);
		nameIn.value = ""; urlIn.value = "";
		renderBmList();
		renderBookmarksRow("bookmarks-row");
		renderBookmarksRow("browser-bookmarks-row");
		toast("Quick link added");
	});
	document.getElementById("bm-url-input").addEventListener("keydown", e => {
		if (e.key === "Enter") document.getElementById("bm-add-btn").click();
	});

	renderBookmarksRow("bookmarks-row");
	renderBookmarksRow("browser-bookmarks-row");
	// Also re-render browser QL whenever page becomes visible (handles tab-switch without reload)
	document.addEventListener("visibilitychange", function() {
		if (!document.hidden && _currentPage === "browser") {
			renderBookmarksRow("browser-bookmarks-row");
		}
	});

	// Update edit button to use SVG
	const editBtn = document.getElementById("bookmarks-edit-btn");
	if (editBtn) editBtn.innerHTML = SVG.edit + " Edit";

	// ── Recently Played (home) ─────────────────────────────────────
	const RECENTS_KEY = "nova_recents";

	function getRecents() {
		try { return JSON.parse(localStorage.getItem(RECENTS_KEY) || "[]"); } catch { return []; }
	}

	function addRecent(game) {
		let list = getRecents();
		list = list.filter(r => r.name !== game.name);
		list.unshift({ name: game.name, image: game.image || "", url: game.url });
		if (list.length > 10) list = list.slice(0, 10);
		localStorage.setItem(RECENTS_KEY, JSON.stringify(list));
		renderRecents();
		renderGamesRecents();
	}

	function renderRecents() {
		const section = document.getElementById("recents-section");
		const row = document.getElementById("recents-row");
		if (!section || !row) return;
		const list = getRecents();
		if (!list.length) { section.classList.add("hidden"); return; }
		section.classList.remove("hidden");
		row.innerHTML = "";
		list.forEach(r => {
			const card = document.createElement("div");
			card.className = "recent-card";
			card.style.cursor = "pointer";
			if (r.image) {
				card.innerHTML = `<img class="recent-card-img" src="${r.image}" onerror="this.style.display='none';this.nextSibling.style.display='flex'" /><div class="recent-card-img" style="display:none;align-items:center;justify-content:center;opacity:.5">${SVG.controller}</div><div class="recent-card-name">${r.name}</div>`;
			} else {
				card.innerHTML = `<div class="recent-card-img" style="display:flex;align-items:center;justify-content:center;opacity:.5">${SVG.controller}</div><div class="recent-card-name">${r.name}</div>`;
			}
			card.addEventListener("click", () => goTo(r.url));
			row.appendChild(card);
		});
	}

	// ── Recently Played (games page) ──────────────────────────────
	function renderGamesRecents() {
		const section = document.getElementById("games-recents-section");
		const row = document.getElementById("games-recents-row");
		if (!section || !row) return;
		const list = getRecents();
		if (!list.length) { section.classList.add("hidden"); return; }
		section.classList.remove("hidden");
		row.innerHTML = "";
		list.slice(0, 8).forEach(r => {
			const card = document.createElement("div");
			card.className = "recent-card";
			card.style.cursor = "pointer";
			if (r.image) {
				card.innerHTML = `<img class="recent-card-img" src="${r.image}" onerror="this.style.display='none';this.nextSibling.style.display='flex'" /><div class="recent-card-img" style="display:none;align-items:center;justify-content:center;opacity:.5">${SVG.controller}</div><div class="recent-card-name">${r.name}</div>`;
			} else {
				card.innerHTML = `<div class="recent-card-img" style="display:flex;align-items:center;justify-content:center;opacity:.5">${SVG.controller}</div><div class="recent-card-name">${r.name}</div>`;
			}
			card.addEventListener("click", () => goTo(r.url));
			row.appendChild(card);
		});
	}

	document.getElementById("recents-clear-btn").addEventListener("click", () => {
		localStorage.removeItem(RECENTS_KEY);
		renderRecents();
		renderGamesRecents();
		toast("Recently played cleared");
	});

	const gamesClearBtn = document.getElementById("games-recents-clear-btn");
	if (gamesClearBtn) gamesClearBtn.addEventListener("click", () => {
		localStorage.removeItem(RECENTS_KEY);
		renderRecents();
		renderGamesRecents();
		toast("Recently played cleared");
	});

	renderRecents();

	// ── Games ──────────────────────────────────────────────────────
	let _allGames = [];
	let _favs = new Set(JSON.parse(localStorage.getItem("nova_favs") || "[]"));
	function saveFavs() { localStorage.setItem("nova_favs", JSON.stringify([..._favs])); }

	function makeGameCard(g, isFav) {
		const div = document.createElement("div");
		div.className = "game-card";
		const favBtnHTML = `<button class="fav-btn ${isFav ? 'active' : ''}" title="${isFav ? 'Unfavorite' : 'Favorite'}">${isFav ? SVG.star : SVG.starOutline}</button>`;
		div.innerHTML = `
			${favBtnHTML}
			<img src="${g.image}" loading="lazy" onerror="this.style.display='none'" />
			<div class="game-name">${g.name}</div>
		`;
		div.querySelector(".fav-btn").addEventListener("click", ev => {
			ev.stopPropagation();
			if (_favs.has(g.name)) { _favs.delete(g.name); toast("Removed from favorites"); }
			else { _favs.add(g.name); toast("Added to favorites"); }
			saveFavs(); renderGames(_currentQuery);
		});
		div.addEventListener("click", () => {
			addRecent(g);
			goTo(g.url);
		});
		return div;
	}

	function makeSkeleton(n) {
		const f = document.createDocumentFragment();
		for (let i = 0; i < n; i++) {
			const d = document.createElement("div");
			d.className = "game-skeleton";
			d.innerHTML = '<div class="skel-img"></div><div class="skel-name"></div>';
			f.appendChild(d);
		}
		return f;
	}

	let _currentQuery = "";
	function renderGames(query) {
		_currentQuery = query;
		const q = query.trim().toLowerCase();
		const filtered = q ? _allGames.filter(g => g.name.toLowerCase().includes(q)) : _allGames;
		const favs = filtered.filter(g => _favs.has(g.name));
		const rest  = filtered.filter(g => !_favs.has(g.name));
		const favSection = document.getElementById("fav-section");
		const favGrid    = document.getElementById("fav-grid");
		const grid       = document.getElementById("game-grid");
		if (favs.length && !q) {
			favSection.style.display = "block"; favGrid.innerHTML = "";
			favs.forEach(g => favGrid.appendChild(makeGameCard(g, true)));
		} else { favSection.style.display = "none"; }
		if (!filtered.length) { grid.innerHTML = "<div class='games-empty'>No games found.</div>"; return; }
		grid.innerHTML = "";
		(q ? filtered : rest).forEach(g => grid.appendChild(makeGameCard(g, _favs.has(g.name))));
	}

	const FAKE_GAMES = [
		{ name:"Void Racer",    image:"", url:"#" },
		{ name:"Pixel Dungeon X", image:"", url:"#" },
		{ name:"Neon Drift",    image:"", url:"#" },
		{ name:"Star Siege",    image:"", url:"#" },
		{ name:"Tomb Quest",    image:"", url:"#" },
		{ name:"Cyber Punch",   image:"", url:"#" },
		{ name:"Frost Tower",   image:"", url:"#" },
		{ name:"Solar Wars",    image:"", url:"#" },
		{ name:"Shadow Run",    image:"", url:"#" },
		{ name:"Blaze Arena",   image:"", url:"#" },
		{ name:"Reef Rider",    image:"", url:"#" },
		{ name:"Mech Strike",   image:"", url:"#" },
	];

	let _gamesLoaded = false;
	function maybeLoadGames() {
		if (_gamesLoaded) return;
		_gamesLoaded = true;
		const grid = document.getElementById("game-grid");
		const progressWrap = document.getElementById("games-progress-wrap");
		const progressBar  = document.getElementById("games-progress-bar");
		const subtitle = document.getElementById("games-subtitle");

		grid.innerHTML = ""; grid.appendChild(makeSkeleton(24));
		progressWrap.classList.remove("hidden");
		progressBar.style.width = "15%";

		let prog = 15;
		const ticker = setInterval(() => {
			prog = Math.min(prog + Math.random() * 12, 85);
			progressBar.style.width = prog + "%";
		}, 200);

		fetch("/games.json")
			.then(r => r.json())
			.then(games => {
				clearInterval(ticker);
				progressBar.style.width = "100%";
				_allGames = games;
				subtitle.textContent = `${games.length} games — play anywhere, anytime`;
				setTimeout(() => {
					progressWrap.classList.add("hidden");
					progressBar.style.width = "0%";
					renderGames("");
					renderGamesRecents();
				}, 300);
			})
			.catch(() => {
				clearInterval(ticker);
				progressWrap.classList.add("hidden");
				_allGames = FAKE_GAMES.map(g => ({ ...g }));
				subtitle.textContent = `${_allGames.length} games — play anywhere, anytime`;
				renderGames("");
			});
	}
	document.getElementById("game-search").addEventListener("input", function() { renderGames(this.value); });

	// ── Apps ───────────────────────────────────────────────────────
	let _allApps = [];
	let _appFavs = new Set(JSON.parse(localStorage.getItem("nova_app_favs") || "[]"));
	function saveAppFavs() { localStorage.setItem("nova_app_favs", JSON.stringify([..._appFavs])); }

	function makeAppCard(a, isFav) {
		const div = document.createElement("div");
		div.className = "game-card" + (a.error ? " app-unavailable" : "");
		const badge = a.error ? '<span class="app-badge app-badge-err">Unavailable</span>'
		            : a.partial ? '<span class="app-badge app-badge-partial">Partial</span>'
		            : '';
		const favBtnHTML = `<button class="fav-btn ${isFav ? 'active' : ''}" title="${isFav ? 'Unfavorite' : 'Favorite'}">${isFav ? SVG.star : SVG.starOutline}</button>`;
		div.innerHTML = `
			${favBtnHTML}
			${badge}
			<img src="${a.image || ''}" loading="lazy" onerror="this.style.display='none'" />
			<div class="game-name">${a.name}</div>
		`;
		div.querySelector(".fav-btn").addEventListener("click", ev => {
			ev.stopPropagation();
			if (_appFavs.has(a.name)) { _appFavs.delete(a.name); toast("Removed from favorites"); }
			else { _appFavs.add(a.name); toast("Added to favorites"); }
			saveAppFavs(); renderApps(_currentAppQuery);
		});
		div.addEventListener("click", () => {
			if (a.error) { toast(a.name + " is currently unavailable"); return; }
			if (a.say) { toast(a.say, 4500); }
			if (!a.url) return;
			if (a.blank) { window.open(a.url, "_blank"); return; }
			goTo(a.url);
		});
		return div;
	}

	let _currentAppQuery = "";
	function renderApps(query) {
		_currentAppQuery = query;
		const q = query.trim().toLowerCase();
		const filtered = q ? _allApps.filter(a => a.name.toLowerCase().includes(q)) : _allApps;
		const favs = filtered.filter(a => _appFavs.has(a.name));
		const rest  = filtered.filter(a => !_appFavs.has(a.name));
		const favSection = document.getElementById("app-fav-section");
		const favGrid    = document.getElementById("app-fav-grid");
		const grid       = document.getElementById("app-grid");
		if (favs.length && !q) {
			favSection.style.display = "block"; favGrid.innerHTML = "";
			favs.forEach(a => favGrid.appendChild(makeAppCard(a, true)));
		} else { favSection.style.display = "none"; }
		if (!filtered.length) { grid.innerHTML = "<div class='games-empty'>No apps found.</div>"; return; }
		grid.innerHTML = "";
		(q ? filtered : rest).forEach(a => grid.appendChild(makeAppCard(a, _appFavs.has(a.name))));
	}

	let _appsLoaded = false;
	function maybeLoadApps() {
		if (_appsLoaded) return;
		_appsLoaded = true;
		const grid        = document.getElementById("app-grid");
		const progressWrap = document.getElementById("apps-progress-wrap");
		const progressBar  = document.getElementById("apps-progress-bar");
		const subtitle     = document.getElementById("apps-subtitle");

		grid.innerHTML = ""; grid.appendChild(makeSkeleton(24));
		progressWrap.classList.remove("hidden");
		progressBar.style.width = "15%";

		let prog = 15;
		const ticker = setInterval(() => {
			prog = Math.min(prog + Math.random() * 12, 85);
			progressBar.style.width = prog + "%";
		}, 200);

		fetch("/apps.json")
			.then(r => r.json())
			.then(apps => {
				clearInterval(ticker);
				progressBar.style.width = "100%";
				_allApps = apps;
				subtitle.textContent = `${apps.length} apps — browse anywhere`;
				setTimeout(() => {
					progressWrap.classList.add("hidden");
					progressBar.style.width = "0%";
					renderApps("");
				}, 300);
			})
			.catch(() => {
				clearInterval(ticker);
				progressWrap.classList.add("hidden");
				grid.innerHTML = "<div style='color:var(--muted);padding:2rem'>Failed to load apps.</div>";
			});
	}
	document.getElementById("app-search").addEventListener("input", function() { renderApps(this.value); });

	// ── Pre-fetch games + apps in background ──
	(function prefetchData() {
		fetch("/games.json").then(r => r.json()).then(data => { if (!_allGames.length) _allGames = data; }).catch(() => {});
		fetch("/apps.json").then(r => r.json()).then(data => { if (!_allApps.length) _allApps = data; }).catch(() => {});
	})();

	// ── Unified Home Search Dropdown (games + apps) ────────────────
	(function initHomeSearch() {
		const input    = document.getElementById("search-input");
		const dropdown = document.getElementById("home-search-dropdown");
		const MAX_EACH = 6;
		let _activeIdx = -1;

		function getItems() { return Array.from(dropdown.querySelectorAll(".hsd-item")); }

		function setActive(idx) {
			const items = getItems();
			items.forEach((el, i) => el.classList.toggle("hsd-active", i === idx));
			_activeIdx = idx;
		}

		function launchItem(item) {
			if (!item) return;
			const url   = item.dataset.url;
			const blank = item.dataset.blank === "true";
			hideDropdown();
			input.value = "";
			if (!url) return;
			if (blank) { window.open(url, "_blank"); return; }
			navigate(url);
		}

		function hideDropdown() {
			dropdown.classList.add("hidden");
			dropdown.innerHTML = "";
			_activeIdx = -1;
		}

		function buildDropdown(q) {
			const query = q.trim().toLowerCase();
			if (!query) { hideDropdown(); return; }

			const gMatches = _allGames.filter(g => g.name.toLowerCase().includes(query)).slice(0, MAX_EACH);
			const aMatches = _allApps.filter(a => a.name.toLowerCase().includes(query) && !a.error).slice(0, MAX_EACH);

			dropdown.innerHTML = "";

			if (!gMatches.length && !aMatches.length) {
				dropdown.innerHTML = '<div class="hsd-empty">No results — press Enter to search the web</div>';
				dropdown.classList.remove("hidden");
				return;
			}

			function addSection(label, items, type) {
				if (!items.length) return;
				const sec = document.createElement("div");
				sec.className = "hsd-section-label";
				sec.textContent = label;
				dropdown.appendChild(sec);
				items.forEach(item => {
					const div = document.createElement("div");
					div.className = "hsd-item";
					div.dataset.url   = item.url || item.link || "";
					div.dataset.blank = item.blank ? "true" : "false";
					div.innerHTML = '<img src="' + (item.image || '') + '" loading="lazy" onerror="this.style.opacity=0" />'
						+ '<span class="hsd-item-name">' + item.name + '</span>'
						+ '<span class="hsd-item-type">' + type + '</span>';
					div.addEventListener("mousedown", function(e) { e.preventDefault(); launchItem(div); });
					dropdown.appendChild(div);
				});
			}

			addSection("Games", gMatches, "game");
			addSection("Apps",  aMatches, "app");

			const hint = document.createElement("div");
			hint.className = "hsd-hint";
			hint.innerHTML = '<span><kbd>↑↓</kbd> navigate</span><span><kbd>↵</kbd> open</span><span><kbd>Esc</kbd> close</span>';
			dropdown.appendChild(hint);
			dropdown.classList.remove("hidden");
			_activeIdx = -1;
		}

		input.addEventListener("input", function() { buildDropdown(this.value); });

		input.addEventListener("keydown", function(e) {
			const items = getItems();
			if (e.key === "ArrowDown") {
				e.preventDefault();
				setActive(Math.min(_activeIdx + 1, items.length - 1));
			} else if (e.key === "ArrowUp") {
				e.preventDefault();
				setActive(Math.max(_activeIdx - 1, 0));
			} else if (e.key === "Enter") {
				if (_activeIdx >= 0 && items[_activeIdx]) { e.preventDefault(); launchItem(items[_activeIdx]); }
			} else if (e.key === "Escape") {
				hideDropdown();
			}
		});

		input.addEventListener("blur",  () => setTimeout(hideDropdown, 150));
		input.addEventListener("focus", function() { if (this.value.trim()) buildDropdown(this.value); });
	})();


	// ── Save data ──────────────────────────────────────────────────
	const dlBtn = document.getElementById("download-save-btn");
	if (dlBtn) dlBtn.innerHTML = SVG.download + " Download";
	const ulBtn = document.getElementById("upload-save-btn");
	if (ulBtn) ulBtn.innerHTML = SVG.upload + " Upload";

	document.getElementById("download-save-btn").addEventListener("click", () => {
		const data = {};
		for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); data[k] = localStorage.getItem(k); }
		const a = document.createElement("a");
		a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
		a.download = "nova-save-" + new Date().toISOString().slice(0,10) + ".json";
		a.click(); URL.revokeObjectURL(a.href);
		toast("Save data downloaded");
	});
	document.getElementById("upload-save-btn").addEventListener("click", () => document.getElementById("save-file-input").click());
	document.getElementById("save-file-input").addEventListener("change", function() {
		const file = this.files[0]; if (!file) return;
		const reader = new FileReader();
		reader.onload = e => {
			try {
				const data = JSON.parse(e.target.result);
				let count = 0;
				for (const [k, v] of Object.entries(data)) { localStorage.setItem(k, v); count++; }
				if (data.nova_panic_key) { panicKey = data.nova_panic_key; keyDisplay.textContent = panicKey.toUpperCase(); }
				if (data.nova_panic_url) { panicURL = data.nova_panic_url; panicURLInput.value = panicURL; }
				if (data.nova_homepage) homepageInput.value = data.nova_homepage;
				if (data.nova_theme) applyTheme(data.nova_theme);
				if (data.nova_favs) { _favs = new Set(JSON.parse(data.nova_favs)); renderGames(_currentQuery); }
				toast("Restored " + count + " setting" + (count !== 1 ? "s" : ""));
			} catch { toast("Invalid save file"); }
		};
		reader.readAsText(file); this.value = "";
	});

	window.addEventListener("load", () => searchIn.focus());


	// ── Single-frame Scramjet proxy (no tab bar) ───────────────────
	(function () {
		const fc = document.getElementById('frame-container');
		const loadingBar = document.getElementById('loading');
		if (!fc) return;

		let _scReady = false;
		let _iframe = null;
		let _scFrame = null;

		function waitForScramjet(cb) {
			if (typeof scramjet !== 'undefined' && typeof scramjet.createFrame === 'function') { cb(); return; }
			setTimeout(() => waitForScramjet(cb), 100);
		}

		function initFrame() {
			if (_iframe) return;
			_iframe = document.createElement('iframe');
			_iframe.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border:none;display:block;';
			_iframe.allow = 'fullscreen';
			fc.appendChild(_iframe);
			_scFrame = scramjet.createFrame(_iframe);

			_iframe.addEventListener('load', () => {
				if (loadingBar) loadingBar.style.display = 'none';
				try {
					const real = _scFrame.url?.toString();
					if (real) urlBar.value = real;
				} catch(e) {}
			});

			_frame = {
				go(url) {
					fc.classList.add('has-content');
					if (loadingBar) loadingBar.style.display = 'block';
					_scFrame.go(url);
					urlBar.value = url;
				},
				back()    { try { _scFrame.back();    } catch(e) {} },
				forward() { try { _scFrame.forward(); } catch(e) {} },
				reload()  { try { _scFrame.reload();  } catch(e) {} },
				get url() { try { return _scFrame.url; } catch(e) { return ''; } }
			};

			if (_pendingNav) { _frame.go(_pendingNav); _pendingNav = null; }
		}

		document.getElementById('back-btn')?.addEventListener('click',   () => _frame?.back());
		document.getElementById('fwd-btn')?.addEventListener('click',    () => _frame?.forward());
		document.getElementById('reload-btn')?.addEventListener('click', () => _frame?.reload());

		urlBar.addEventListener('keydown', e => {
			if (e.key === 'Enter') {
				const r = resolveURL(urlBar.value);
				if (r) { switchPage('browser'); if (_frame) { _frame.go(r); } else { _pendingNav = r; } }
				urlBar.blur();
			}
		});

		waitForScramjet(() => {
			_scReady = true;
			initFrame();
		});
	})();



});

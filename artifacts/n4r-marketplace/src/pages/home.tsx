import { useState, useMemo } from "react";
import { Link } from "wouter";
import Layout from "@/components/layout";

const CDN = "https://steamcommunity-a.akamaihd.net/economy/image";
const CDN2 = "https://community.cloudflare.steamstatic.com/economy/image";

const ALL_ITEMS = [
  {
    id: 1,
    name: "AK-47 | Redline",
    sub: "Field-Tested",
    price: 24.50,
    type: "Rifle",
    tradeType: "bot",
    image: `${CDN}/-9a81dlWLwJ2UUGcVs_nsVtzdOEdtWwKGZZLQHTxDZ7I56KU0Zwwo4NUX4oFJZEHLbXH5ApeO4YmlhxYQknCRvCo04DEVlxkKgpot7HxfDhjxszJemkV09-5lpKKqPrxN7LEmyVQ7MEpiLuSrYmnjQO3-UdsZGHyd4_Bd1RvNQ7T_FDrw-_ng5Pu75iY1zI97bhLsvQz/256x256`,
  },
  {
    id: 2,
    name: "AWP | Dragon Lore",
    sub: "Field-Tested",
    price: 1899.00,
    type: "Sniper Rifle",
    tradeType: "p2p",
    image: `${CDN}/-9a81dlWLwJ2UUGcVs_nsVtzdOEdtWwKGZZLQHTxDZ7I56KU0Zwwo4NUX4oFJZEHLbXH5ApeO4YmlhxYQknCRvCo04DEVlxkKgpot621FAR17P7NdTRH-t26q4SZlvD7PYTQgXtu5cB1g_zMu9zw3g2yrkVtZ2r6IoSVdAU-ZVrY_lS6lb_ogsDqu57NmCQ27iJx53nD30vgUTXWscs/256x256`,
  },
  {
    id: 3,
    name: "M4A4 | Howl",
    sub: "Minimal Wear",
    price: 1250.00,
    type: "Rifle",
    tradeType: "p2p",
    image: `${CDN}/-9a81dlWLwJ2UUGcVs_nsVtzdOEdtWwKGZZLQHTxDZ7I56KU0Zwwo4NUX4oFJZEHLbXH5ApeO4YmlhxYQknCRvCo04DEVlxkKgpou-6kejhjxszFJTwT09S5g4yCmfDLP7LWnn8f65Mli7DH9tXziQTgqUY4YmmnINSUJwQ-YVnT_wS7yOzngMW07ZrOmmwj5HeObpQQtA/256x256`,
  },
  {
    id: 4,
    name: "Glock-18 | Fade",
    sub: "Factory New",
    price: 420.00,
    type: "Pistol",
    tradeType: "bot",
    image: `${CDN2}/-9a81dlWLwJ2UUGcVs_nsVtzdOEdtWwKGZZLQHTxDZ7I56KU0Zwwo4NUX4oFJZEHLbXH5ApeO4YmlhxYQknCRvCo04DEVlxkKgposbaqKAxf0vL3dzxG6eO6nYeDg7miYr7VlWgHscN32LyT8dmm31XgrxdtZzvzJYDGIFM2Y16D-FfvlOu9m9bi66Oq9HyE/256x256`,
  },
  {
    id: 5,
    name: "Desert Eagle | Blaze",
    sub: "Factory New",
    price: 89.00,
    type: "Pistol",
    tradeType: "bot",
    image: `https://community.steamstatic.com/economy/image/-9a81dlWLwJ2UUGcVs_nsVtzdOEdtWwKGZZLQHTxDZ7I56KU0Zwwo4NUX4oFJZEHLbXH5ApeO4YmlhxYQknCRvCo04DEVlxkKgposr-kLAtl7PLJTjtO7dGzh7-HnvD8J_XVkjoFuMYiiLqUrI-k3le3r0s5amj7d9eTI1I-M1rW-Fm_xO-50Jfvot2XnhS4_w8U/256x256`,
  },
  {
    id: 6,
    name: "USP-S | Kill Confirmed",
    sub: "Minimal Wear",
    price: 45.00,
    type: "Pistol",
    tradeType: "p2p",
    image: `${CDN}/-9a81dlWLwJ2UUGcVs_nsVtzdOEdtWwKGZZLQHTxDZ7I56KU0Zwwo4NUX4oFJZEHLbXH5ApeO4YmlhxYQknCRvCo04DEVlxkKgpoo6m1FBRp3_bGcjhQ09-jq5WYh8j_OrfdqWhe5sN4mOTE8bP5gVO8v109YDj0do7Dcw9taA6C81K_k-_n1pfp6MnOnSZhu3Qm4SrfzBbkg01McKUx0iC2I2fd/256x256`,
  },
  {
    id: 7,
    name: "AK-47 | Vulcan",
    sub: "Minimal Wear",
    price: 62.00,
    type: "Rifle",
    tradeType: "bot",
    image: `${CDN}/-9a81dlWLwJ2UUGcVs_nsVtzdOEdtWwKGZZLQHTxDZ7I56KU0Zwwo4NUX4oFJZEHLbXH5ApeO4YmlhxYQknCRvCo04DEVlxkKgpot7HxfDhjxszJemkV09-5lpKKqPrxN7LEno-AvsJ9g-3Io76iiAGy_xFqYGiic9KScAJvaFvT-gO2k-i7jJG-u8jNnWJa/256x256`,
  },
  {
    id: 8,
    name: "AWP | Asiimov",
    sub: "Field-Tested",
    price: 38.50,
    type: "Sniper Rifle",
    tradeType: "p2p",
    image: `${CDN}/-9a81dlWLwJ2UUGcVs_nsVtzdOEdtWwKGZZLQHTxDZ7I56KU0Zwwo4NUX4oFJZEHLbXH5ApeO4YmlhxYQknCRvCo04DEVlxkKgpot621FAR17P7NdTRH-t26q4SZlvD7PYTZwj8JvJwnjanH9I2h3AW3-hVoYz7zLI7Acw85Z1nT-le9wLq70MKuvJiXnhS4_w8U/256x256`,
  },
  {
    id: 9,
    name: "P250 | Asiimov",
    sub: "Field-Tested",
    price: 14.20,
    type: "Pistol",
    tradeType: "bot",
    image: `${CDN}/-9a81dlWLwJ2UUGcVs_nsVtzdOEdtWwKGZZLQHTxDZ7I56KU0Zwwo4NUX4oFJZEHLbXH5ApeO4YmlhxYQknCRvCo04DEVlxkKgpopujwezhjxszYI2gS092lnYmGmOHLPr7Vn35cpsB0j7qZoNn32QW2-xJoYGHzd9SWdwQ5ZgvYrFO9kOrn08XouJ_KyCR9-n51cFMXX4s/256x256`,
  },
];

const CS2_HEADER = "https://cdn.cloudflare.steamstatic.com/steam/apps/730/header.jpg";
const CS2_CAPSULE = "https://cdn.cloudflare.steamstatic.com/steam/apps/730/capsule_616x353.jpg";
const CS2_HERO = "https://cdn.cloudflare.steamstatic.com/steam/apps/730/library_hero.jpg";

const SORT_OPTIONS = [
  { value: "price_asc", label: "Цена ↑" },
  { value: "price_desc", label: "Цена ↓" },
  { value: "name_asc", label: "Название" },
];

export default function Home() {
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [tradeFilter, setTradeFilter] = useState("all");
  const [sort, setSort] = useState("price_asc");

  const allTypes = ["all", ...Array.from(new Set(ALL_ITEMS.map((i) => i.type)))];

  const filtered = useMemo(() => {
    let items = ALL_ITEMS;
    if (search) items = items.filter((i) => i.name.toLowerCase().includes(search.toLowerCase()) || i.sub.toLowerCase().includes(search.toLowerCase()));
    if (typeFilter !== "all") items = items.filter((i) => i.type === typeFilter);
    if (tradeFilter !== "all") items = items.filter((i) => i.tradeType === tradeFilter);
    if (sort === "price_asc") items = [...items].sort((a, b) => a.price - b.price);
    if (sort === "price_desc") items = [...items].sort((a, b) => b.price - a.price);
    if (sort === "name_asc") items = [...items].sort((a, b) => a.name.localeCompare(b.name));
    return items;
  }, [search, typeFilter, tradeFilter, sort]);

  return (
    <Layout>
      <div className="space-y-8">
        {/* Hero banner with CS2 artwork */}
        <div className="relative rounded-xl overflow-hidden border border-border min-h-[240px]">
          <img
            src={CS2_HERO}
            alt="Counter-Strike 2"
            className="absolute inset-0 w-full h-full object-cover object-center opacity-30"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-background via-background/80 to-transparent" />
          <div className="relative p-8 md:p-12 max-w-2xl">
            <p className="text-xs font-mono text-primary uppercase tracking-widest mb-2">
              CS2 Skin Marketplace
            </p>
            <h1 className="text-3xl md:text-4xl font-bold tracking-tight mb-3 leading-tight">
              Trade with full<br />transparency.
            </h1>
            <p className="text-muted-foreground font-mono text-sm max-w-lg">
              Every price calculated by a deterministic formula: base + liquidity_fee + spread.
              No surprises. Bot trades execute instantly. P2P trades save you up to 5%.
            </p>
            <div className="flex gap-3 mt-6">
              <Link href="/pricing">
                <button className="text-sm font-mono bg-primary text-primary-foreground px-4 py-2 rounded hover:opacity-90 transition-opacity">
                  See Pricing
                </button>
              </Link>
              <Link href="/auth">
                <button className="text-sm font-mono border border-border text-muted-foreground px-4 py-2 rounded hover:text-foreground hover:border-primary/50 transition-colors">
                  Connect Steam
                </button>
              </Link>
            </div>
          </div>
        </div>

        {/* CS2 game banners row */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="relative rounded-lg overflow-hidden border border-border aspect-video group cursor-pointer">
            <img src={CS2_CAPSULE} alt="Counter-Strike 2" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
            <div className="absolute inset-0 bg-gradient-to-t from-background/90 via-background/20 to-transparent" />
            <div className="absolute bottom-3 left-3">
              <p className="text-xs font-mono text-primary uppercase tracking-wider">Featured Game</p>
              <p className="font-bold text-sm">Counter-Strike 2</p>
            </div>
          </div>

          <div className="relative rounded-lg overflow-hidden border border-primary/20 bg-primary/5 aspect-video flex flex-col items-center justify-center gap-2 p-4">
            <div className="text-center space-y-1">
              <p className="text-4xl font-bold font-mono text-primary">$0</p>
              <p className="text-xs font-mono text-muted-foreground uppercase tracking-wider">Hidden Fees</p>
            </div>
            <div className="w-full border-t border-primary/20 pt-3 flex justify-around text-center">
              <div>
                <p className="text-lg font-bold font-mono">3%</p>
                <p className="text-xs font-mono text-muted-foreground">P2P Fee</p>
              </div>
              <div className="border-l border-border" />
              <div>
                <p className="text-lg font-bold font-mono">8%</p>
                <p className="text-xs font-mono text-muted-foreground">Bot Fee</p>
              </div>
              <div className="border-l border-border" />
              <div>
                <p className="text-lg font-bold font-mono">30m</p>
                <p className="text-xs font-mono text-muted-foreground">SLA</p>
              </div>
            </div>
          </div>

          <div className="relative rounded-lg overflow-hidden border border-border aspect-video group cursor-pointer">
            <img src={CS2_HEADER} alt="CS2 Header" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
            <div className="absolute inset-0 bg-gradient-to-t from-background/90 via-background/20 to-transparent" />
            <div className="absolute bottom-3 left-3">
              <p className="text-xs font-mono text-yellow-400 uppercase tracking-wider">5M+ Players</p>
              <p className="font-bold text-sm">Active CS2 Community</p>
            </div>
          </div>
        </div>

        {/* Stats bar */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[
            { label: "24h Volume", value: "$1.2M" },
            { label: "Active Listings", value: "8,432" },
            { label: "Bot Trades", value: "3,210" },
            { label: "P2P Trades", value: "1,842" },
          ].map(({ label, value }) => (
            <div key={label} className="bg-card border border-border rounded-lg p-4">
              <p className="text-xs font-mono text-muted-foreground uppercase tracking-wider">{label}</p>
              <p className="text-xl font-bold font-mono mt-1">{value}</p>
            </div>
          ))}
        </div>

        {/* Search + filters */}
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск скинов..."
              className="flex-1 bg-card border border-border rounded px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary"
              data-testid="search-input"
            />
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              className="bg-card border border-border rounded px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary text-muted-foreground"
            >
              {SORT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap gap-2">
            {/* Trade type filter */}
            {(["all", "bot", "p2p"] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTradeFilter(t)}
                className={`text-xs font-mono px-3 py-1.5 rounded border transition-colors ${
                  tradeFilter === t
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-card text-muted-foreground border-border hover:border-primary/50"
                }`}
              >
                {t === "all" ? "Все типы" : t.toUpperCase()}
              </button>
            ))}
            <div className="w-px bg-border mx-1" />
            {/* Weapon type filter */}
            {allTypes.map((t) => (
              <button
                key={t}
                onClick={() => setTypeFilter(t)}
                className={`text-xs font-mono px-3 py-1.5 rounded border transition-colors ${
                  typeFilter === t
                    ? "bg-primary/20 text-primary border-primary/30"
                    : "bg-card text-muted-foreground border-border hover:border-primary/50"
                }`}
              >
                {t === "all" ? "Все оружия" : t}
              </button>
            ))}
          </div>
        </div>

        {/* Listings */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-bold tracking-tight">Listings</h2>
            <span className="text-xs font-mono text-muted-foreground">
              {filtered.length} из {ALL_ITEMS.length}
            </span>
          </div>

          {filtered.length === 0 && (
            <div className="bg-card border border-border rounded-lg p-12 text-center">
              <p className="text-muted-foreground font-mono text-sm">Ничего не найдено. Попробуй другой запрос.</p>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((item) => (
              <div
                key={item.id}
                className="bg-card border border-border rounded-lg overflow-hidden group hover:border-primary/40 transition-colors cursor-pointer"
                data-testid={`item-card-${item.id}`}
              >
                <div className="aspect-[4/3] bg-gradient-to-br from-background to-card/80 relative flex items-center justify-center overflow-hidden">
                  <img
                    src={item.image}
                    alt={item.name}
                    className="w-40 h-40 object-contain group-hover:scale-110 transition-transform duration-300 drop-shadow-lg"
                    onError={(e) => {
                      (e.target as HTMLImageElement).style.display = "none";
                    }}
                  />
                  <div className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-card/60 pointer-events-none" />
                  <div className="absolute top-2 right-2">
                    <span className={`text-xs font-mono px-2 py-1 rounded border ${
                      item.tradeType === "bot"
                        ? "text-primary bg-primary/10 border-primary/20"
                        : "text-yellow-400 bg-yellow-400/10 border-yellow-400/20"
                    }`}>
                      {item.tradeType.toUpperCase()}
                    </span>
                  </div>
                  <div className="absolute top-2 left-2">
                    <span className="text-xs font-mono text-muted-foreground bg-background/70 px-1.5 py-0.5 rounded">
                      {item.type}
                    </span>
                  </div>
                </div>
                <div className="p-4 space-y-2">
                  <div>
                    <p className="font-medium text-sm">{item.name}</p>
                    <p className="text-xs text-muted-foreground font-mono">{item.sub}</p>
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <span className="font-mono font-bold text-primary">
                      ${item.price.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                    </span>
                    <Link href="/auth">
                      <button className="text-xs font-mono bg-primary/10 text-primary px-3 py-1.5 rounded border border-primary/20 hover:bg-primary hover:text-primary-foreground transition-colors">
                        Buy
                      </button>
                    </Link>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* How it works */}
        <div className="bg-card border border-border rounded-lg overflow-hidden">
          <div className="relative h-24 overflow-hidden">
            <img src={CS2_HERO} alt="CS2" className="w-full h-full object-cover object-top opacity-20" />
            <div className="absolute inset-0 flex items-center px-6">
              <h2 className="font-bold tracking-tight text-lg">Как работает N4R</h2>
            </div>
          </div>
          <div className="p-6 grid grid-cols-1 md:grid-cols-3 gap-6 text-sm font-mono">
            {[
              { step: "01", title: "Подключи Steam", desc: "Свяжи аккаунт через OpenID. Инвентарь синхронизируется автоматически." },
              { step: "02", title: "Bot или P2P", desc: "Bot: мгновенная сделка, ~8% наценки. P2P: до 60 мин ожидания, ~3% наценки." },
              { step: "03", title: "SLA-гарантия", desc: "30-минутный дедлайн на вывод. При нарушении — автоматическая компенсация." },
            ].map(({ step, title, desc }) => (
              <div key={step} className="space-y-2">
                <p className="text-primary font-bold text-2xl">{step}</p>
                <p className="font-bold text-foreground font-sans">{title}</p>
                <p className="text-muted-foreground text-xs leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Layout>
  );
}

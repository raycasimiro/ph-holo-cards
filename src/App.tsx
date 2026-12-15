import { OverlayScrollbars } from "overlayscrollbars";
import { DebugOverlay, debugEnabled } from "./DebugOverlay";
import { useEffect } from "react";
import type { CardEntry } from "./CardGallery";
import { CardGallery } from "./CardGallery";

type CardOptions = Partial<CardEntry> & {
  masked?: boolean;
  frameMasked?: boolean;
};

function card(
  slug: string,
  { masked = true, frameMasked = true, ...overrides }: CardOptions = {},
): CardEntry {
  const dir = `${import.meta.env.BASE_URL}images/${slug}`;

  return {
    id: slug,
    src: `${dir}/mesh.glb`,
    texture: `${dir}/texture.webp`,
    frame: `${dir}/frame.webp`,
    ...(masked ? { mask: `${dir}/mask.webp` } : {}),
    ...(frameMasked ? { frameMask: `${dir}/frame-mask.webp` } : {}),
    ...overrides,
  };
}

const CARDS: CardEntry[] = [
  card("manny-pacquiao", {
    name: 'Manny "Pacman" Pacquiao',
    stats: [
      { value: "62", label: "Wins" },
      { value: "39", label: "Win by KO" },
      { value: "8", label: "Losses" },
      { value: "3", label: "Draws" },
    ],
    info: "Filipino boxer regarded as one of the greatest of all time — the only fighter to win world titles in eight different weight divisions across a career spanning more than two decades.",
    photoCredit: "Chris Hyde / Getty Images",
  }),
  card("hidilyn-diaz", {
    name: "Hidilyn Diaz",
    stats: [{ value: "224", suffix: "kg", label: "Olympic record" }],
    medals: [
      { count: 1, type: "Gold", event: "Tokyo Olympics 2020" },
      { count: 1, type: "Silver", event: "Rio Olympics 2016" },
    ],
    info: "Won the Philippines' first Olympic gold medal at Tokyo 2020 in women's 55 kg weightlifting, setting an Olympic record with a 224 kg combined lift.",
    photoCredit: "Edgard Garrido / Reuters",
  }),
  card("carlos-yulo", {
    name: "Carlos Yulo",
    stats: [
      { value: "8", label: "World Championship \n medals" },
      { value: "3", label: "World titles" },
    ],
    medals: [
      { count: 2, type: "Gold", event: "Paris Olympics 2024" },
      { count: 2, type: "Gold", event: "Aichi-Nagoya Asian Games 2026" },
      {
        count: 1,
        type: "Gold",
        event: "Jakarta World Championships 2025",
      },
      {
        count: 1,
        type: "Bronze",
        event: "Jakarta World Championships 2025",
      },
    ],
    info: "First Filipino double Olympic champion, taking gold in both floor exercise and vault at Paris 2024. Added floor and vault gold at the 2026 Asian Games — the first Asian Games gymnastics medals ever won by a Filipino.",
    photoCredit: "Jamie Squire / Getty Images",
  }),
  card("ej-obiena", {
    name: "EJ Obiena",
    stats: [
      { value: "10", label: "World ranking \n (Oct 2026)" },
      { value: "6.00", suffix: "m", label: "Personal best \n (Asian record)" },
    ],
    medals: [
      { count: 1, type: "Gold", event: "Aichi-Nagoya Asian Games 2026" },
      { count: 1, type: "Gold", event: "Hangzhou Asian Games 2022" },
    ],
    info: "Asian record holder and former world No. 2. Defended his Asian Games title at Aichi-Nagoya 2026 with a Games-record 5.91 m, two years after missing the Paris 2024 podium on countback.",
    photoCredit: "Agence France-Presse / Getty Images",
  }),
  card("alex-eala", {
    name: "Alex Eala",
    stats: [
      { value: "17", label: "Highest ranking \n (Nov 2026)" },
      { value: "1", label: "WTA \n singles title" },
      { value: "3", label: "Junior Grand \n Slam titles" },
    ],
    medals: [
      { count: 1, type: "Bronze", event: "Aichi-Nagoya Asian Games 2026" },
      { count: 2, type: "Bronze", event: "Hangzhou Asian Games 2022" },
    ],
    info: "First Filipina to win a WTA Tour singles title, at the 2026 Washington Open, and the first Filipino to reach a Grand Slam fourth round in the Open Era, at Wimbledon 2026. Climbed to a career-high world No. 17 in November 2026.",
    photoCredit: "Sarah Stier / Getty Images",
  }),
  card("nesthy-petecio", {
    name: "Nesthy Petecio",
    medals: [
      { count: 1, type: "Silver", event: "Tokyo Olympics 2020" },
      { count: 1, type: "Bronze", event: "Paris Olympics 2024" },
    ],
    info: "Featherweight boxer and the first Filipina to medal in Olympic boxing. Silver at Tokyo 2020 and bronze at Paris 2024 made her the first Filipino boxer to medal at two Games.",
    photoCredit: "Luis Robayo / Getty Images",
  }),
  card("margielyn-didal", {
    name: "Margielyn Didal",
    stats: [{ value: "7", label: "Tokyo 2020 finish" }],
    medals: [
      { count: 1, type: "Gold", event: "Asian Games Jakarta 2018" },
      { count: 2, type: "Gold", event: "SEA Games 2019" },
    ],
    info: "Street skateboarder who finished seventh in the first-ever Olympic skateboarding contest at Tokyo 2020. Asian Games gold medalist and multi-time SEA Games champion.",
    photoCredit: "Philippine Olympic Committee",
  }),
  card("carlo-paalam", {
    name: "Carlo Paalam",
    stats: [{ value: "3", label: "Ranked wins \n en route" }],
    medals: [{ count: 1, type: "Silver", event: "Tokyo Olympics 2020" }],
    info: "Flyweight boxer who took silver at Tokyo 2020 — the first Filipino man to medal in Olympic boxing since 1996. Flag-bearer for the Philippines at the Paris 2024 opening ceremony.",
    photoCredit: "Luis Robayo / Getty Images",
  }),
  card("aira-villegas", {
    name: "Aira Villegas",
    stats: [{ value: "3", label: "Wins en route" }],
    medals: [{ count: 1, type: "Bronze", event: "Paris Olympics 2024" }],
    info: "Light flyweight boxer who claimed bronze at Paris 2024 on her Olympic debut, part of the Philippines' most successful Olympic showing in history.",
    photoCredit: "Peter Cziborra / Reuters",
  }),
];

function App() {
  useEffect(() => {
    // Skip custom scrollbars where the native ones already overlay the page
    // (iOS, Android, macOS by default). On iOS Safari 26 OverlayScrollbars'
    // scroll viewport stops at the top of the floating toolbar, which clips
    // the gallery there until it re-measures.
    const instance = OverlayScrollbars(
      { target: document.body, cancel: { nativeScrollbarsOverlaid: true } },
      {},
    );

    return () => instance.destroy();
  }, []);

  return (
    <>
      <CardGallery cards={CARDS} />
      {debugEnabled() && <DebugOverlay />}
    </>
  );
}

export default App;

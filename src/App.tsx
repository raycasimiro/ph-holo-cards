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
    preview: `${dir}/card-preview.webp`,
    frame: `${dir}/frame.webp`,
    ...(masked ? { mask: `${dir}/mask.webp` } : {}),
    ...(frameMasked ? { frameMask: `${dir}/frame-mask.webp` } : {}),
    ...overrides,
  };
}

const CARDS: CardEntry[] = [
  card("manny-pacquiao", {
    headline: "Eight-division world champion",
    name: 'Manny "Pacman" Pacquiao',
    stats: [
      { value: "62", label: "Wins" },
      { value: "39", label: "Win by KO" },
      { value: "8", label: "Losses" },
      { value: "3", label: "Draws" },
    ],
    info: "Filipino boxer regarded as one of the greatest of all time — the only fighter to win world titles in eight different weight divisions. Inducted into the International Boxing Hall of Fame in 2025, then came out of retirement to fight WBC welterweight champion Mario Barrios to a majority draw.",
    photoCredit: "Chris Hyde / Getty Images",
  }),
  card("hidilyn-diaz", {
    headline: "Philippines' first Olympic gold medalist",
    name: "Hidilyn Diaz",
    stats: [{ value: "224", suffix: "kg", label: "Olympic record" }],
    medals: [
      { count: 1, type: "Gold", event: "Tokyo Olympics 2020" },
      { count: 1, type: "Gold", event: "Jakarta Asian Games 2018" },
      { count: 1, type: "Silver", event: "Rio Olympics 2016" },
    ],
    info: "Won the Philippines' first Olympic gold medal at Tokyo 2020 in women's 55 kg weightlifting, setting an Olympic record with a 224 kg combined lift. Now teaches weightlifting at UP Diliman, and was tournament director when the sport became a regular Palarong Pambansa event in 2026.",
    photoCredit: "Edgard Garrido / Reuters",
  }),
  card("carlos-yulo", {
    headline: "Two-time Olympic gold medalist",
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
    info: "First Filipino double Olympic champion, taking gold in both floor exercise and vault at Paris 2024. Swept the same two events at the 2026 Asian Games — the first Asian Games gymnastics medals won by a Filipino — to complete a set of Olympic, world, Asian and SEA Games titles.",
    photoCredit: "Jamie Squire / Getty Images",
  }),
  card("ej-obiena", {
    headline: "Two-time World Championships medalist",
    name: "EJ Obiena",
    stats: [
      { value: "10", label: "World ranking \n (Oct 2026)" },
      { value: "6.00", suffix: "m", label: "Personal best \n (Asian record)" },
    ],
    medals: [
      { count: 1, type: "Gold", event: "Aichi-Nagoya Asian Games 2026" },
      { count: 1, type: "Silver", event: "Budapest World Championships 2023" },
      { count: 1, type: "Gold", event: "Hangzhou Asian Games 2022" },
      { count: 1, type: "Bronze", event: "Eugene World Championships 2022" },
    ],
    info: "Asian record holder and former world No. 2. Capped a 10-win 2026 season by defending his Asian Games title with a Games-record 5.91 m, then climbed back into the world top 10.",
    photoCredit: "Agence France-Presse / Getty Images",
  }),
  card("alex-eala", {
    headline: "Philippines' first WTA singles champion",
    name: "Alex Eala",
    stats: [
      { value: "15", label: "Highest ranking \n (Nov 2026)" },
      { value: "1", label: "WTA \n singles title" },
      { value: "3", label: "Junior Grand \n Slam titles" },
    ],
    medals: [
      { count: 1, type: "Bronze", event: "Aichi-Nagoya Asian Games 2026" },
      { count: 1, type: "Gold", event: "Thailand SEA Games 2025" },
      { count: 2, type: "Bronze", event: "Hangzhou Asian Games 2022" },
    ],
    info: "First Filipina to win a WTA Tour singles title, at the 2026 Washington Open, and the first Filipino to reach a Grand Slam fourth round in the Open Era, at Wimbledon 2026. Finished the season at a career-high world No. 15 after reaching the Hong Kong Open final.",
    photoCredit: "Sarah Stier / Getty Images",
  }),
  card("nesthy-petecio", {
    headline: "Two-time Olympic medalist",
    name: "Nesthy Petecio",
    medals: [
      { count: 1, type: "Bronze", event: "Paris Olympics 2024" },
      { count: 1, type: "Silver", event: "Tokyo Olympics 2020" },
      { count: 1, type: "Gold", event: "Ulan-Ude World Championships 2019" },
      { count: 1, type: "Silver", event: "Jeju World Championships 2014" },
    ],
    info: "Featherweight boxer and the first Filipina to medal in Olympic boxing. Silver at Tokyo 2020 and bronze at Paris 2024 made her the first Filipino boxer to medal at two Games, on top of a 2019 world title.",
    photoCredit: "Luis Robayo / Getty Images",
  }),
  card("margielyn-didal", {
    headline: "Asian Games gold medalist",
    name: "Margielyn Didal",
    stats: [{ value: "7", label: "Tokyo 2020 finish" }],
    medals: [
      { count: 1, type: "Bronze", event: "FISE World Series Shanghai 2026" },
      { count: 2, type: "Gold", event: "SEA Games 2019" },
      { count: 1, type: "Gold", event: "Asian Games Jakarta 2018" },
    ],
    info: "Street skateboarder who finished seventh in the first-ever Olympic skateboarding contest at Tokyo 2020. Back on the podium in 2026 after an injury-hit 2024, placing third at Street League Santa Monica and taking bronze at the FISE World Series in Shanghai.",
    photoCredit: "Philippine Olympic Committee",
  }),
  card("carlo-paalam", {
    headline: "Olympic silver medalist",
    name: "Carlo Paalam",
    stats: [{ value: "63", label: "Amateur \n wins" }],
    medals: [
      { count: 1, type: "Silver", event: "Aichi-Nagoya Asian Games 2026" },
      { count: 1, type: "Silver", event: "Tokyo Olympics 2020" },
      { count: 1, type: "Bronze", event: "Jakarta Asian Games 2018" },
    ],
    info: "Flyweight boxer who took silver at Tokyo 2020 — the first Filipino man to medal in Olympic boxing since 1996. Added Asian Games silver at 55 kg in 2026, beating the reigning world champion in the semifinal before a split-decision loss in the final.",
    photoCredit: "Luis Robayo / Getty Images",
  }),
  card("aira-villegas", {
    headline: "Olympic bronze medalist",
    name: "Aira Villegas",
    stats: [{ value: "2", label: "SEA Games \n medals" }],
    medals: [
      { count: 1, type: "Silver", event: "Thailand SEA Games 2025" },
      { count: 1, type: "Bronze", event: "Paris Olympics 2024" },
      { count: 1, type: "Bronze", event: "Philippines SEA Games 2019" },
    ],
    info: "Light flyweight boxer who claimed bronze at Paris 2024 on her Olympic debut, part of the Philippines' most successful Olympic showing in history. Added SEA Games silver in Thailand in 2025.",
    photoCredit: "Peter Cziborra / Reuters",
  }),
];

function App() {
  useEffect(() => {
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

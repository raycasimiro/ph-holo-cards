import { OverlayScrollbars } from "overlayscrollbars";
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
    stats: [{ value: "4", label: "World Championship \n medals" }],
    medals: [
      { count: 2, type: "Gold", event: "Paris Olympics 2024" },
      {
        count: 1,
        type: "Silver",
        event: "Antwerp World Championships 2023",
      },
      { count: 2, type: "Gold", event: "Hangzhou Asian Games 2022" },
      {
        count: 1,
        type: "Gold",
        event: "Liverpool World Championships 2022",
      },
    ],
    info: "First Filipino double Olympic champion, taking gold in both floor exercise and vault at Paris 2024 — the country's first-ever Olympic medals in gymnastics.",
    photoCredit: "Jamie Squire / Getty Images",
  }),
  card("ej-obiena", {
    name: "EJ Obiena",
    stats: [
      { value: "2", label: "Highest world ranking \n (Aug 2026)" },
      { value: "5.90", suffix: "m", label: "Cleared" },
    ],
    medals: [{ count: 1, type: "Gold", event: "Asian Games Hangzhou 2022" }],
    info: "Asia's top-ranked pole vaulter and second in the world. Finished fourth at Paris 2024, clearing 5.90 m — the same height as the bronze medalist, missing the podium on countback.",
    photoCredit: "Agence France-Presse / Getty Images",
  }),
  card("alex-eala", {
    name: "Alex Eala",
    stats: [
      { value: "18", label: "Highest ranking \n (Aug 2026)" },
      { value: "1", label: "WTA \n singles title" },
      { value: "3", label: "Junior Grand \n Slam titles" },
    ],
    info: "First Filipina to win a WTA Tour singles title, at the 2026 Washington Open. Peaked at world No. 29 and previously won the 2022 US Open girls' juniors title.",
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
    // Overlay scrollbars sit on top of content rather than reserving a gutter,
    // so opening the modal (which hides the native scrollbar) doesn't shift
    // the layout.
    const instance = OverlayScrollbars(document.body, {});

    return () => instance.destroy();
  }, []);

  return <CardGallery cards={CARDS} />;
}

export default App;

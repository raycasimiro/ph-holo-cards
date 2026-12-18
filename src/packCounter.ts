const PACKS_URL = `${import.meta.env.BASE_URL}api/packs`;

let openedPackCounted = false;

async function requestPackTotal(method: "GET" | "POST") {
  const response = await fetch(PACKS_URL, { method });
  if (!response.ok) {
    throw new Error(`Pack counter answered ${response.status}`);
  }
  const body: unknown = await response.json();
  if (
    typeof body === "object" &&
    body !== null &&
    "total" in body &&
    typeof body.total === "number"
  ) {
    return body.total;
  }
  throw new Error("Pack counter sent no total");
}

export function readPackTotal() {
  return requestPackTotal("GET");
}

export function countOpenedPack() {
  if (openedPackCounted) {
    return null;
  }
  openedPackCounted = true;
  return requestPackTotal("POST");
}

const WATCH_INTERVAL_MS = 5000;
const WATCH_CHECK_LIMIT = 24;

export function watchPackTotal(onTotal: (total: number) => void) {
  let checksLeft = WATCH_CHECK_LIMIT;
  let timer = 0;
  let stopped = false;

  const check = () => {
    if (stopped || checksLeft <= 0) {
      return;
    }
    checksLeft -= 1;
    readPackTotal().then(
      (total) => {
        if (!stopped) {
          onTotal(total);
        }
      },
      () => {},
    );
  };

  const schedule = () => {
    window.clearInterval(timer);
    if (document.visibilityState !== "visible" || checksLeft <= 0) {
      return;
    }
    timer = window.setInterval(() => {
      check();
      if (checksLeft <= 0) {
        window.clearInterval(timer);
      }
    }, WATCH_INTERVAL_MS);
  };

  const onVisibilityChange = () => {
    if (document.visibilityState === "visible") {
      check();
    }
    schedule();
  };

  document.addEventListener("visibilitychange", onVisibilityChange);
  schedule();

  return () => {
    stopped = true;
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisibilityChange);
  };
}

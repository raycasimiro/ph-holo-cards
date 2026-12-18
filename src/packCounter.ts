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

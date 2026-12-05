// Страны, для которых у ГБ есть SMS-провайдер: с номером другой страны
// регистрация проходит, но телефон у юзера остаётся пустым.
// Эндпоинт: GET /api/phone/otp-countries → { countries: ["PL", "DE", ...] }
// (same-origin прокси на nginx ленда).
//
// Запрос стартует инлайн-скриптом в <head> (window.__otpCountriesPromise),
// здесь — тот же код на случай, если скрипта нет: кэш 60 с, таймаут 2 с.
// Принцип fail-open: только валидный список включает ограничение. Сеть, таймаут,
// не-JSON, 4xx/5xx, пустой или кривой список → null, форма работает как раньше.

const ENDPOINT = "/api/phone/otp-countries";
const CACHE_KEY = "otpCountries:v1";
const CACHE_TTL_MS = 60000;
const TIMEOUT_MS = 2000;
const ISO2 = /^[A-Za-z]{2}$/;

const validList = (list) =>
  Array.isArray(list) &&
  list.length > 0 &&
  list.every((code) => typeof code === "string" && ISO2.test(code))
    ? list
    : null;

const readCache = () => {
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY));
    const age = cached ? Date.now() - cached.ts : -1;
    const list = cached && validList(cached.countries);
    return list && age >= 0 && age < CACHE_TTL_MS ? list : null;
  } catch {
    return null;
  }
};

const writeCache = (list) => {
  try {
    localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({ ts: Date.now(), countries: list }),
    );
  } catch {}
};

const loadOtpCountries = async () => {
  const cached = readCache();
  if (cached) return cached;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(ENDPOINT, {
      credentials: "omit",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (res.status !== 200) return null;
    const list = validList((await res.json())?.countries);
    if (list) writeCache(list);
    return list;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

// Promise<Set<iso2 в нижнем регистре> | null>. Никогда не реджектится.
export const otpCountriesReady = Promise.resolve(
  window.__otpCountriesPromise || loadOtpCountries(),
)
  .then((list) => {
    const valid = validList(list);
    return valid ? new Set(valid.map((code) => code.toLowerCase())) : null;
  })
  .catch(() => null);

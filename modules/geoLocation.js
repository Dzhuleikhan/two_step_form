import {
  countryLanguagesMap,
  SupportedLanguages,
  countryZipCodeTranslates,
  getPostalCodeFormat,
} from "../public/data";
import { translations } from "../public/translations";

export async function getLocation() {
  const fallback = { countryCode: "PL", currency: { code: "PLN" } };

  try {
    // Запрос уже запущен инлайн-скриптом в <head>
    if (window.__geoPromise) return await window.__geoPromise;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);

    const url = `https://${window.location.host}/geo-api/api/check?accessKey=0439ba6e-6092-46c2-9aeb-8662065bc43c`;
    const response = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);

    if (!response.ok) throw new Error("Bad API response");

    const data = await response.json();
    return data;
  } catch (err) {
    console.log("API failed, applying fallback GEO");
    return fallback;
  }
}

export let geoData = await getLocation();

export const getSupportedLanguage = (countryCode) => {
  if (countryCode in countryLanguagesMap) {
    const languages = countryLanguagesMap[countryCode];
    for (let language of languages) {
      if (SupportedLanguages.includes(language)) {
        return language;
      }
    }
  }
  return "en";
};

// Коды браузера, расходящиеся с кодами словарей ленда
const BROWSER_LANG_ALIASES = {
  no: "nb", // норвежский: браузер шлёт макро-код
  nn: "nb", // нюнорск отдаём на букмоле
  lg: "lm", // луганда: ISO-код lg, словарь лежит под lm
  ak: "tw", // акан: словарь лежит под tw (чви)
};

// Проверяем и словарь: в SupportedLanguages есть bn/id без переводов.
const resolveLanguage = (code) => {
  const lang = BROWSER_LANG_ALIASES[code] ?? code;

  return SupportedLanguages.includes(lang) && translations[lang] ? lang : null;
};

// Любая ошибка чтения ?lang= не должна ронять ленд — тогда берём язык браузера
const getUrlLanguage = () => {
  try {
    const urlLang =
      new URLSearchParams(window.location.search).get("lang") ?? "";
    return resolveLanguage(urlLang.trim().toLowerCase().split(/[-_]/)[0]);
  } catch {
    return null;
  }
};

// Язык ленда: ?lang= из URL, затем язык браузера; не поддерживаем их — en.
// Гео на выбор языка не влияет.
// Считаем здесь, а не в language.js: значение уходит в /register как lang,
// а twoStepForm читает localStorage раньше, чем language.js успевает отработать.
export const getInitialLanguage = () => {
  const urlLang = getUrlLanguage();
  if (urlLang) return urlLang;

  // navigator.language даёт локали вида pt-BR / az-Latn-AZ — берём первый сегмент
  return resolveLanguage(navigator.language.split("-")[0]) ?? "en";
};

localStorage.setItem("preferredLanguage", getInitialLanguage());
export const language = localStorage.getItem("preferredLanguage");

export const settingZipCodePlaceholder = (countryCode) => {
  const zipCodeLabel = document.querySelector(".two-step-zipcode-label");
  const base = countryZipCodeTranslates[countryCode] || "ZIP Code";
  const format = getPostalCodeFormat(countryCode);
  // Подсказываем юзеру ожидаемый формат прямо в лейбле, напр. "Kod pocztowy (00-001)"
  zipCodeLabel.textContent = format?.example
    ? `${base} (${format.example})`
    : base;
};

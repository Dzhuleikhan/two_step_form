import intlTelInput from "intl-tel-input";
import { Metadata } from "libphonenumber-js/core";
import minMetadata from "libphonenumber-js/metadata.min.json";
import { isValidPhoneNumber } from "libphonenumber-js";
import { otpCountriesReady } from "./phoneOtpCountries";
import { geoData, geoReady, isGeoFallback } from "./geoLocation";
import { translate } from "./i18n";

// В поиске стран нет видимого «ничего не найдено»: библиотека кладёт этот текст
// только в скрытый для глаза .iti__a11y-text, а список молча пустеет. Рисуем
// заглушку через CSS (.iti__country-list:empty::after), а текст отдаём ей
// переменной — так он переводится вместе со страницей.
const syncNoResultsText = () => {
  const lang = document.documentElement.lang || "en";

  document.documentElement.style.setProperty(
    "--iti-zero-results",
    JSON.stringify(translate(lang, "countryNotFound")),
  );
};

syncNoResultsText();
window.addEventListener("lang:changed", syncNoResultsText);

const getPossibleLengths = (countryCode) => {
  try {
    const meta = new Metadata(minMetadata);
    meta.selectNumberingPlan(countryCode);
    return meta.numberingPlan.possibleLengths();
  } catch {
    return null;
  }
};

const getMaxDigitsForCountry = (countryCode) => {
  const lengths = getPossibleLengths(countryCode);
  return lengths ? Math.max(...lengths) : 15;
};

// Национальный номер с нуля не начинается - это trunk prefix для набора внутри
// страны, в E.164 ему места нет.
const stripTrunkPrefix = (digits) => digits.replace(/^0+/, "");

const stripDuplicatedDialCode = (digits, countryCode, dialCode) => {
  if (!dialCode || !digits.startsWith(dialCode)) return digits;
  const rest = digits.slice(dialCode.length);
  const lengths = getPossibleLengths(countryCode);
  if (!rest || !lengths) return digits;
  const maxLen = Math.max(...lengths);
  if (digits.length > maxLen && rest.length <= maxLen) return rest;
  if (isValidPhoneNumber("+" + dialCode + digits)) return digits;
  if (isValidPhoneNumber("+" + digits)) return rest;
  if (lengths.includes(rest.length) && !lengths.includes(digits.length)) {
    return rest;
  }
  return digits;
};

const twoStepPhoneInput = document.querySelector(".two-step-phone-input");

const geoIpLookup = (success, failure) => {
  if (geoData && geoData.countryCode) {
    success(geoData.countryCode);
  } else {
    success("PL");
  }
};

// Собственные строки библиотеки английские. Свой словарь тут не подставить
// один раз навсегда: язык меняется на лету, а опции читаются при создании
// инпута — поэтому i18n считаем на каждое пересоздание.
const buildI18n = () => {
  const lang = document.documentElement.lang || "en";

  return {
    searchPlaceholder: translate(lang, "searchPlaceholder"),
    zeroSearchResults: translate(lang, "countryNotFound"),
  };
};

const baseOptions = {
  initialCountry: "auto",
  separateDialCode: true,
  useFullscreenPopup: false,
  autoPlaceholder: "aggressive",
  loadUtils: () => import("intl-tel-input/utils"),
  geoIpLookup,
  customPlaceholder: function (selectedCountryPlaceholder) {
    return selectedCountryPlaceholder.replace(/[0-9]/g, "X");
  },
};

// Страны с SMS-провайдером ГБ (phoneOtpCountries); null — без ограничения.
let onlyCountries = null;

// опции для нового инстанса: база, SMS-страны и актуальные переводы
const withI18n = (extra = {}) => ({
  ...baseOptions,
  ...(onlyCountries && { onlyCountries }),
  ...extra,
  i18n: buildI18n(),
});

const fixItiLTR = () => {
  const container = twoStepPhoneInput
    .closest(".iti")
    ?.querySelector(".iti__country-container");
  if (container) {
    container.style.left = "0px";
    container.style.right = "auto";
  }
};

export let twoStepiti = intlTelInput(twoStepPhoneInput, withI18n());
fixItiLTR();

let currentFormat = null;

const updatePhoneFormat = () => {
  const placeholder = twoStepPhoneInput.getAttribute("placeholder");
  if (!placeholder) return;
  currentFormat = placeholder;
};

// Позиция сразу за n-й цифрой отформатированной строки (n=0 - самое начало).
// Нужна, чтобы вернуть курсор туда же, где он стоял до переформатирования.
const caretAfterDigits = (text, n) => {
  if (n <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] >= "0" && text[i] <= "9" && ++seen === n) return i + 1;
  }
  return text.length;
};

const formatPhoneValue = () => {
  // Курсор считаем В ЦИФРАХ, а не в символах: разделители при переформатировании
  // сдвигаются, а количество цифр слева от курсора - нет. Без этого курсор
  // улетал в конец номера при любой правке в середине.
  const selStart =
    twoStepPhoneInput.selectionStart ?? twoStepPhoneInput.value.length;
  const digitsBeforeCaret = (
    twoStepPhoneInput.value.slice(0, selStart).match(/\d/g) || []
  ).length;

  const countryData = twoStepiti.getSelectedCountryData();
  const countryCode = countryData.iso2?.toUpperCase();
  const dialCode = countryData.dialCode;
  const maxDigits = getMaxDigitsForCountry(countryCode);
  // Внешний вызов нужен для вставки вида "0048 501 234 567": сначала снимается
  // префикс выхода на межгород, потом дублирующий код страны, потом остаток.
  const raw = stripTrunkPrefix(
    stripDuplicatedDialCode(
      stripTrunkPrefix(twoStepPhoneInput.value.replace(/\D/g, "")),
      countryCode,
      dialCode,
    ),
  );
  const digits = raw.slice(0, maxDigits);

  if (digits.length === 0) {
    twoStepPhoneInput.value = "";
    return;
  }

  // Цифр могло стать меньше, чем было слева от курсора (обрезка по maxDigits,
  // снятие ведущего нуля или дубля кода страны) - прижимаем к последней цифре.
  const caretDigits = Math.min(digitsBeforeCaret, digits.length);

  if (!currentFormat) {
    twoStepPhoneInput.value = digits;
    twoStepPhoneInput.setSelectionRange(caretDigits, caretDigits);
    return;
  }

  const templateDigits = (currentFormat.match(/X/g) || []).length;

  let formatted = "";
  let digitIndex = 0;

  for (let i = 0; i < currentFormat.length; i++) {
    if (currentFormat[i] === "X") {
      if (digitIndex < digits.length) {
        formatted += digits[digitIndex++];
      } else {
        formatted += "X";
      }
    } else {
      formatted += currentFormat[i];
    }
  }

  if (digits.length > templateDigits) {
    formatted += digits.slice(templateDigits);
  }

  twoStepPhoneInput.value = formatted;
  const caret = caretAfterDigits(formatted, caretDigits);
  twoStepPhoneInput.setSelectionRange(caret, caret);
};

const applyGeoCountry = (detail) => {
  const countryCode = detail?.countryCode?.toLowerCase() || "pl";
  safeRecreateIti(countryCode);
};

window.addEventListener("geoReady", (e) => applyGeoCountry(e.detail));

// Гео доехало позже таймаута — код страны был дефолтным. Пересоздаём инпут
// только на пустом поле: иначе затрём уже введённый игроком номер.
window.addEventListener("geo:refined", (e) => {
  if (twoStepPhoneInput.value) return;
  applyGeoCountry(e.detail);
});

// | ПОКАЗ ТЕЛЕФОНА (phoneOtpCountries)
// Блок телефона (шаг 2) скрыт в разметке, пока не пришли список SMS-стран ГБ
// и гео. Гео здесь не готово к запуску модуля: решение ждём по geoReady
// (промис из geoLocation, тот же, что шлёт событие geoReady), а порядок
// прихода гео и списка не важен — ждём оба.
// Гео в списке — показываем с выпадашкой только из стран списка. Гео не в
// списке — оставляем скрытым: номер всё равно не сохранится, регистрация идёт
// с phone="" (twoStepForm.js исключает телефон из валидации шага 2).
// Списка нет (ошибка, таймаут 2 с) или гео — дефолт, а не ответ сервера
// (isGeoFallback) — показываем как раньше, без ограничения.
// Решение принимается один раз; поздний geo:refined его не меняет.
// Страховка: решения нет за 2,5 с после запуска модуля (гео не пришло,
// список висит) или оно упало — показываем как раньше, иначе пустой скрытый
// телефон навсегда держал бы кнопку шага 2 выключенной.
// Вторая страховка — инлайн-скрипт в <head>: если этот модуль не дошёл до
// решения за 3,5 с после DOMContentLoaded, он сам показывает блок и ставит
// __phoneFailsafeShown.
const DECIDE_TIMEOUT_MS = 2500;
let phoneState = "pending";

const setPhoneState = (state) => {
  if (phoneState === state) return;
  phoneState = state;
  window.__phoneDecided = true;
  if (state === "shown") {
    const phoneGroup = twoStepPhoneInput.closest(".two-step-group-phone");
    if (phoneGroup) phoneGroup.style.display = "";
  }
  window.dispatchEvent(
    new CustomEvent("phoneInput:decided", { detail: { state } }),
  );
};

const decidePhone = (state) => {
  if (phoneState === "pending") setPhoneState(state);
};

export const isPhoneInputHidden = () => phoneState === "hidden";

// destroy у iti не идемпотентен: повторный вызов удаляет родителя инпута,
// то есть всю группу телефона. Поэтому помним, стоит ли инстанс.
let itiAlive = true;

// Конструктор iti мог упасть, уже обернув инпут, — снимаем обёртку.
const unwrapIti = () => {
  const wrapper = twoStepPhoneInput.parentElement;
  if (!wrapper?.classList.contains("iti")) return;
  wrapper.parentNode.insertBefore(twoStepPhoneInput, wrapper);
  wrapper.remove();
};

const recreateIti = (initialCountry) => {
  if (itiAlive) twoStepiti.destroy();
  else unwrapIti();
  itiAlive = false;
  twoStepiti = intlTelInput(
    twoStepPhoneInput,
    withI18n({ initialCountry }),
  );
  itiAlive = true;
  fixItiLTR();
  currentFormat = null;
};

// Пересоздание, которое не бросает: упавший iti не должен ломать гео и смену языка.
function safeRecreateIti(initialCountry) {
  try {
    recreateIti(initialCountry);
  } catch {
    currentFormat = null;
  }
}

setTimeout(() => decidePhone("shown"), DECIDE_TIMEOUT_MS);

Promise.all([otpCountriesReady, geoReady])
  .then(([otpCountries]) => {
    if (phoneState !== "pending") return;
    const geoCountry = (geoData?.countryCode || "").toLowerCase();
    // Страховка в <head> уже показала поле — оставляем как раньше, без ограничения.
    if (
      !otpCountries ||
      !geoCountry ||
      isGeoFallback ||
      window.__phoneFailsafeShown
    ) {
      return decidePhone("shown");
    }
    if (!otpCountries.has(geoCountry)) return decidePhone("hidden");

    try {
      onlyCountries = [...otpCountries];
      recreateIti(geoCountry);
    } catch {
      onlyCountries = null;
      safeRecreateIti(geoCountry);
    }
    decidePhone("shown");
  })
  .catch(() => decidePhone("shown"));

twoStepPhoneInput.addEventListener("focus", updatePhoneFormat);
twoStepPhoneInput.addEventListener("input", formatPhoneValue);
twoStepPhoneInput.addEventListener("countrychange", () => {
  currentFormat = null;
  twoStepPhoneInput.value = "";
  updatePhoneFormat();
});

export function updateTelInputLanguage() {
  let currentCountry;
  try {
    currentCountry = twoStepiti.getSelectedCountryData().iso2;
  } catch {}
  safeRecreateIti(currentCountry || "auto");
}

import {
  countryCurrencyData,
  countryFlags,
  getPostalCodeMode,
  getPostalCodeFormat,
  getAddressFieldOrder,
  getRegionMode,
  getRegionOptions,
  getRegionByPostalCode,
  getFieldLabelKey,
  getLocalFieldLabel,
  isHouseNumberRequired,
  hasApartmentField,
  formatPostalCode,
  validatePostalCodeFormat,
} from "../public/data";
import { geoData, geoReady, settingZipCodePlaceholder } from "./geoLocation";
import { twoStepiti, isPhoneInputHidden } from "./itiTelInput";
import { newDomain } from "./fetchingDomain";
import { getUrlParameter } from "./params";
import {
  gameSession,
  registerPlayer,
  getRegisterRequest,
  getFreespinsCount,
} from "./gameFetch";
import { isRegTest, showRegTestRequest } from "./regTest";
import { translate } from "./i18n";
import gsap from "gsap";
import { enableKeyboardSelect } from "./keyboardSelect";
import { isValidPhoneNumber } from "libphonenumber-js";
import flatpickr from "flatpickr";
import {
  checkPhoneAvailability,
  getPhoneStatus,
  phoneTakenMessage,
} from "./phoneAvailability";
import {
  checkEmailAvailability,
  getEmailStatus,
  normalizeEmail,
  emailTakenMessage,
} from "./emailAvailability";

const CDN = "https://3344112-img.b-cdn.net";

// Страховка к атрибутам в разметке: добиваем поля, которым autocomplete не
// проставлен (в том числе созданные скриптом — поиск стран у телефона).
// Уже заданное значение не трогаем: у пароля стоит new-password, и только этот
// токен отучает Chrome подставлять сохранённую пару логин+пароль — "off" он на
// паролях игнорирует, а безусловный цикл затирал new-password сразу после
// разбора бандла.
document.querySelectorAll("input").forEach((input) => {
  if (!input.hasAttribute("autocomplete")) {
    input.setAttribute("autocomplete", "off");
  }
});

const PHONE_ONLY_COUNTRIES = [];
const hideEmail = false; // ВЕТКА email-guard: показываем email для теста проверки почты

// Режим читают обработчики по всему модулю, поэтому это переменная модуля,
// а не локальная: на старте считаем по дефолтной стране, по приходу гео уточняем.
let isPhoneOnlyMode =
  PHONE_ONLY_COUNTRIES.includes(geoData.countryCode) || hideEmail;

const applyPhoneOnlyMode = () => {
  isPhoneOnlyMode =
    PHONE_ONLY_COUNTRIES.includes(geoData.countryCode) || hideEmail;

  if (!isPhoneOnlyMode) return;

  document.querySelector(".two-step-email-wrapper")?.classList.add("hidden");
  document
    .querySelector(".two-step-step2-title-default")
    ?.classList.add("hidden");
  document
    .querySelector(".two-step-step2-title-phone")
    ?.classList.remove("hidden");
};

applyPhoneOnlyMode();
geoReady.then(applyPhoneOnlyMode);

// | ЧИСТКА ПОЛЕЙ
// Браузер восстанавливает введённые значения при перезагрузке, а менеджер
// паролей сам подставляет сохранённую пару почта+пароль. В компьютерном клубе
// это значит, что следующий игрок докручивает до модалки и видит чужие данные.
// Атрибуты autocomplete в разметке закрывают подстановку, а здесь снимаем то,
// что браузер успел восстановить сам.
// readonly помечено поле страны: его заполняет не игрок, а гео или выбор из
// списка. Оно попадало под чистку, и если гео отвечало быстрее события load,
// имя страны стирало вторым проходом — флаг оставался на месте (это <img>),
// а строка рядом пустела. Браузеру там восстанавливать нечего, значение
// всегда ставит скрипт.
const RESTORABLE_FIELDS = [
  ".two-step-form input[type='text']:not([readonly])",
  ".two-step-form input[type='email']:not([readonly])",
  ".two-step-form input[type='password']:not([readonly])",
  ".two-step-form input[type='tel']:not([readonly])",
].join(", ");

const clearFormFields = (keepPromocode = false) => {
  document.querySelectorAll(RESTORABLE_FIELDS).forEach((input) => {
    if (keepPromocode && input.classList.contains("two-step-promocode-input")) {
      return;
    }

    input.value = "";
  });
};

clearFormFields();

// Восстановление может случиться и после разбора модулей, поэтому повторяем на
// load. Промокод к этому моменту уже подставлен из ссылки (promocodeCheck),
// его не трогаем — иначе стёрли бы собственное значение.
window.addEventListener("load", () => clearFormFields(true), { once: true });

// ? SOCIALS TWO STEP FORM

export let twoStepFormData = {
  bonus: "welcome-bonus-1",
  promocode: "",
  email: "",
  password: "",
  firstName: "",
  lastName: "",
  birthday: "",
  gender: "",
  country: "",
  currency: geoData.currency?.code === "RUB" ? "USD" : geoData.currency?.code,
  phone: "",
  state: "",
  city: "",
  street: "",
  houseNumber: "",
  apartment: "",
  zipCode: "",
  lang: "",
};

// | POSTAL CODE FIELD MODE
// Текущий режим поля Postal Code: "hidden" | "optional" | "required".
// Читается в валидации step4, обновляется при выборе страны.
export let postalCodeMode = "required";

// Применяет режим поля Postal Code к DOM в зависимости от страны.
// Запрашивает элементы через querySelector, чтобы вызываться до их const-объявления.
export const applyPostalCodeMode = (countryCode) => {
  postalCodeMode = getPostalCodeMode(countryCode);

  const wrapper = document.querySelector(".two-step-zipcode-wrapper");
  const input = document.querySelector(".two-step-zipcode-input");
  const label = document.querySelector(".two-step-zipcode-label");
  const info = document.querySelector(".two-step-zipcode-info");
  const tooltip = document.querySelector(".two-step-zipcode-tooltip");
  const alert = document.querySelector(".two-step-zipcode-alert");
  if (!wrapper || !input || !label) return;

  tooltip?.classList.remove("is-visible");
  info?.setAttribute("aria-expanded", "false");
  // формат нового поля другой — прошлая ошибка к нему уже не относится
  alert?.classList.add("hidden");

  if (postalCodeMode === "hidden") {
    wrapper.classList.add("hidden");
    wrapper.classList.remove("has-info");
    info?.classList.add("hidden");
    label.classList.remove("two-step-required-label");
    input.value = "";
    twoStepFormData.zipCode = "";
  } else if (postalCodeMode === "optional") {
    wrapper.classList.remove("hidden");
    wrapper.classList.add("has-info");
    info?.classList.remove("hidden");
    label.classList.remove("two-step-required-label");
  } else {
    wrapper.classList.remove("hidden");
    wrapper.classList.remove("has-info");
    info?.classList.add("hidden");
    label.classList.add("two-step-required-label");
  }
};

// | РЕГИОН — вид поля зависит от страны (см. getRegionMode в data.js):
// список (AU, IT, IE), скрытое вычисление по индексу (ES), свободный ввод
// (US, CA и прочие вне ТЗ) или полное отсутствие поля.
export let regionMode = "none";

// Игрок выбрал регион руками — подстановка по индексу больше его не перебивает.
let regionChosenManually = false;

const renderRegionOptions = (countryCode) => {
  const list = document.querySelector(".two-step-region-list");
  if (!list) return;

  list.innerHTML = "";
  getRegionOptions(countryCode).forEach((name) => {
    const item = document.createElement("li");
    item.className =
      "two-step-state-list-item cursor-pointer text-base font-bold tracking-[-0.02em] text-[#1c1c1c]";
    item.textContent = name;
    list.appendChild(item);
  });
};

export const applyRegionField = (countryCode) => {
  regionMode = getRegionMode(countryCode);
  regionChosenManually = false;

  const textWrapper = document.querySelector(".two-step-state-wrapper");
  const textInput = document.querySelector(".two-step-state-input");
  const textLabel = document.querySelector(".two-step-state-label");
  const selectWrapper = document.querySelector(".two-step-region-wrapper");
  const selectInput = document.querySelector(".two-step-region-input");
  const dropdown = document.querySelector(".two-step-region-drowpdown");

  // Прежнее значение всегда сбрасываем: у новой страны свой список регионов, а
  // свободный ввод относился к предыдущей стране.
  twoStepFormData.state = "";
  if (textInput) textInput.value = "";
  if (selectInput) selectInput.value = "";
  textLabel?.classList.remove("active");
  dropdown?.classList.add("hidden");

  textWrapper?.classList.toggle("hidden", regionMode !== "text");
  selectWrapper?.classList.toggle("hidden", regionMode !== "select");

  if (regionMode === "select") renderRegionOptions(countryCode);
};

// Подстановка региона по индексу: AU — штат по диапазону, ES — провинция по
// первым двум цифрам (поля нет, значение только уходит на бэк), IT — провинция
// по справочнику CAP, IE — графство по routing key Eircode.
const applyRegionFromPostalCode = (postal) => {
  if (regionMode !== "select" && regionMode !== "auto") return;
  const region = getRegionByPostalCode(twoStepFormData.country, postal) || "";

  // Ручной выбор в селекте раньше блокировал подстановку насовсем: игрок
  // выбрал Clare, потом ввёл дублинский Eircode — County так и оставался Clare.
  // Теперь побеждает последнее действие: индекс, который даёт регион, его и
  // ставит (и снимает флаг ручного выбора). Индекс, который региона не даёт
  // (недописан / чужой формат), ручной выбор не трогает.
  if (regionChosenManually) {
    if (!region) return;
    regionChosenManually = false;
  }

  // Если новый индекс провинцию не даёт, подставленное по прежнему индексу
  // значение уже неверно — сбрасываем, а не оставляем чужой регион.

  twoStepFormData.state = region;
  if (regionMode === "select") {
    const input = document.querySelector(".two-step-region-input");
    if (input) input.value = region;
  }
};

// | НОМЕР ДОМА — в IE и IS дома бывают без номера, там поле необязательное.
export let houseNumberRequired = true;

export const applyHouseNumberMode = (countryCode) => {
  houseNumberRequired = isHouseNumberRequired(countryCode);
  document
    .querySelector(".two-step-house-label")
    ?.classList.toggle("two-step-required-label", houseNumberRequired);
};

// | КВАРТИРА — поле необязательное везде, а в DE его просто нет.
export const applyApartmentField = (countryCode) => {
  const wrapper = document.querySelector(".two-step-apartment-wrapper");
  const input = document.querySelector(".two-step-apartment-input");
  const label = document.querySelector(".two-step-apartment-label");
  if (!wrapper || !input) return;

  const isVisible = hasApartmentField(countryCode);
  wrapper.classList.toggle("hidden", !isVisible);

  if (!isVisible) {
    input.value = "";
    label?.classList.remove("active");
    twoStepFormData.apartment = "";
  }
};

// | ПОДПИСИ ПОЛЕЙ — в части стран поле называется иначе: в AU квартира это
// Unit, город — Suburb, регион — State / Territory. Подменяем и текст, и ключ
// data-translate, чтобы смена языка сайта подставила уже страновой вариант.
// Местный термин (DK «Etage / side») не переводится: data-translate снимаем,
// иначе смена языка затрёт подпись.
const FIELD_LABEL_SELECTORS = {
  apartment: [".two-step-apartment-label"],
  city: [".two-step-city-label"],
  state: [".two-step-state-label", ".two-step-region-label"],
};

export const applyFieldLabels = (countryCode) => {
  const lang =
    document.documentElement.getAttribute("lang") ||
    localStorage.getItem("preferredLanguage") ||
    "en";

  Object.entries(FIELD_LABEL_SELECTORS).forEach(([field, selectors]) => {
    const localLabel = getLocalFieldLabel(countryCode, field);
    const key = getFieldLabelKey(countryCode, field);
    selectors.forEach((selector) => {
      const label = document.querySelector(selector);
      if (!label) return;
      if (localLabel) {
        label.removeAttribute("data-translate");
        label.textContent = localLabel;
        return;
      }
      label.setAttribute("data-translate", key);
      label.innerHTML = translate(lang, key);
    });
  });
};

// Единая точка: всё, что зависит от страны, пересобирается одним вызовом.
export const applyCountryAddressRules = (countryCode) => {
  settingZipCodePlaceholder(countryCode);
  applyPostalCodeMode(countryCode);
  applyRegionField(countryCode);
  applyHouseNumberMode(countryCode);
  applyApartmentField(countryCode);
  applyFieldLabels(countryCode);
  applyAddressFieldOrder(countryCode);
};

// | ПОРЯДОК АДРЕСНЫХ ПОЛЕЙ — страна решает, в каком порядке игрок вводит адрес.
// Переставляем сами узлы внутри .two-step-address-fields, а не CSS order: Tab
// ходит по порядку DOM, и с order фокус прыгал между полями не так, как они
// стоят на экране. Порядок для страны даёт data.js.
// state — сразу два блока: свободный ввод и выпадающий список региона.
// zip — ячейка целиком: вместе с полем переезжают подсказка и текст ошибки.
const ADDRESS_FIELD_SELECTORS = {
  street: ".two-step-street-wrapper",
  house: ".two-step-house-wrapper",
  apartment: ".two-step-apartment-wrapper",
  city: ".two-step-city-wrapper",
  state: ".two-step-state-wrapper, .two-step-region-wrapper",
  zip: ".two-step-zipcode-cell",
};

export const applyAddressFieldOrder = (countryCode) => {
  const container = document.querySelector(".two-step-address-fields");
  if (!container) return;

  // appendChild переносит узел в конец вместе с обработчиками: проходим поля по
  // порядку страны, и каждое встаёт за предыдущим.
  getAddressFieldOrder(countryCode).forEach((field) => {
    container
      .querySelectorAll(ADDRESS_FIELD_SELECTORS[field])
      .forEach((wrapper) => container.appendChild(wrapper));
  });
};

export const exceptCurrencies = [
  "RON",
  "DKK",
  "HUF",
  "CZK",
  "CHF",
  "PLN",
  "CAD",
  "USD",
  "EUR",
];

export const checkTir1CurrencyMatch = (currency, bonus) => {
  const initialBonus = "welcome-bonus-1";
  const updatedBonus = "welcome-bonus-1-alt";

  if (
    twoStepFormData.bonus !== "crypto" &&
    twoStepFormData.bonus !== "highroller" &&
    twoStepFormData.bonus !== "0"
  ) {
    if (exceptCurrencies.includes(currency)) {
      return updatedBonus;
    }
    return initialBonus;
  }

  return bonus;
};

twoStepFormData.bonus = document.querySelector(
  'input[name="bonus"]:checked',
).value;

twoStepFormData.bonus = checkTir1CurrencyMatch(
  twoStepFormData.currency,
  twoStepFormData.bonus,
);

// | CHOOSING BONUSES

const twoStepBonusCheckbox = document.querySelectorAll(
  ".two-step-bonus-checkbox",
);
const appliedBonusWrapper = document.querySelectorAll(".applied-bonus-wrapper");

twoStepBonusCheckbox.forEach((checkbox) => {
  const input = checkbox.querySelector("input");
  input.addEventListener("change", () => {
    const bonusValue = input.value;
    const bonusImg = input.getAttribute("data-img");
    const bonusName = checkbox.querySelector(
      ".two-step-bonus-checkbox-name",
    ).innerHTML;
    const bonusText = checkbox.querySelector(
      ".two-step-bonus-checkbox-text",
    ).innerHTML;

    twoStepFormData.bonus = bonusValue;

    twoStepFormData.bonus = checkTir1CurrencyMatch(
      twoStepFormData.currency,
      twoStepFormData.bonus,
    );

    appliedBonusWrapper.forEach((appliedBonus) => {
      const img = appliedBonus.querySelector(".applied-bonus-img");
      const name = appliedBonus.querySelector(".applied-bonus-name");
      const text = appliedBonus.querySelector(".applied-bonus-text");

      img.setAttribute("src", bonusImg);
      name.innerHTML = bonusName;
      text.innerHTML = bonusText;
    });
  });
});

export const settingInitialBonusValue = (currency) => {
  const currencyEntry = countryCurrencyData.find(
    (entry) => entry.countryCurrency === currency,
  );

  if (currencyEntry) {
    document.querySelectorAll(".two-step-welcome-amount").forEach((el) => {
      el.innerHTML = currencyEntry.amount;
    });
    document.querySelectorAll(".two-step-welcome-symbol").forEach((el) => {
      el.innerHTML = currencyEntry.countryCurrencySymbol;
    });
    document.querySelectorAll(".two-step-bonus-spins").forEach((el) => {
      el.innerHTML = currencyEntry.spins;
    });
    document.querySelectorAll(".bonus-highroller-amount").forEach((el) => {
      el.innerHTML = currencyEntry.highrollerAmount;
    });
    document.querySelectorAll(".bonus-currency-symbol").forEach((el) => {
      el.innerHTML = currencyEntry.countryCurrency;
    });
  } else {
    document.querySelectorAll(".two-step-welcome-amount").forEach((el) => {
      el.innerHTML = "4500";
    });
    document.querySelectorAll(".two-step-welcome-symbol").forEach((el) => {
      el.innerHTML = "€";
    });
    document.querySelectorAll(".two-step-bonus-spins").forEach((el) => {
      el.innerHTML = "200FS";
    });
    document.querySelectorAll(".bonus-highroller-amount").forEach((el) => {
      el.innerHTML = "180";
    });
    document.querySelectorAll(".bonus-currency-symbol").forEach((el) => {
      el.innerHTML = "EUR";
    });
  }
};

// | INPUTS
const twoStepGeneralInput = document.querySelectorAll(
  ".two-step-general-input",
);

twoStepGeneralInput.forEach((input) => {
  if (input) {
    input.addEventListener("input", () => {
      const label = input.nextElementSibling;
      label.classList.toggle("active", input.value.trim() !== "");
    });
  }
});

// | PROMOCODE
const twoStepPromocodeBtn = document.querySelector(".two-step-promocode-btn");
const twoStepPromocodeWrapper = document.querySelector(
  ".two-step-promocode-wrapper",
);
if (twoStepPromocodeBtn) {
  twoStepPromocodeBtn.addEventListener("click", () => {
    twoStepPromocodeBtn.classList.add("hidden");
    twoStepPromocodeWrapper.classList.add("is-visible");
  });
}

const promocodeWrapperTl = gsap.timeline({ paused: true });

promocodeWrapperTl
  .to(twoStepPromocodeWrapper, { x: -14, duration: 0.03 })
  .to(twoStepPromocodeWrapper, { x: 14, duration: 0.03 })
  .to(twoStepPromocodeWrapper, { x: 0, duration: 0.03 });

if (twoStepPromocodeWrapper) {
  const input = twoStepPromocodeWrapper.querySelector(
    ".two-step-promocode-input",
  );
  const promocodeApplyBtn = twoStepPromocodeWrapper.querySelector(
    ".two-step-promocode-apply-btn",
  );

  input.addEventListener("input", async () => {
    if (twoStepPromocodeWrapper.classList.contains("is-valid")) {
      twoStepFormData.promocode = "";
      console.log("Промокод неверный");
      twoStepPromocodeWrapper.classList.remove("is-valid");
      twoStepPromocodeWrapper.classList.add("is-not-valid");
    }
  });

  promocodeApplyBtn.addEventListener("click", async () => {
    let promoCode = input.value;

    const fetchPromocodes = async () => {
      const res = await fetch(
        `https://${newDomain}/api/v2/promocode/check-available?code=${promoCode.toUpperCase()}`,
      );
      const data = await res.json();
      return data.available;
    };
    const promoIsValid = await fetchPromocodes();
    if (promoIsValid) {
      twoStepFormData.promocode = validateStringInput(
        input.value,
      ).toUpperCase();
      console.log("Промокод верный");
      twoStepPromocodeWrapper.classList.add("is-valid");
      twoStepPromocodeWrapper.classList.remove("is-not-valid");
    } else {
      twoStepFormData.promocode = "";
      console.log("Промокод неверный");
      twoStepPromocodeWrapper.classList.remove("is-valid");
      twoStepPromocodeWrapper.classList.add("is-not-valid");
      promocodeWrapperTl.restart();
    }
  });
}

// | STEP 2 -- EMAIL, PHONE AND PASSWORD

const twoStepFormSecondStep = document.querySelector(".two-step-form-step-2");
if (twoStepFormSecondStep) {
  const twoStepFormSecondStepBtn =
    twoStepFormSecondStep.querySelector(".next-step-btn");

  const twoStepFormEmailInput = twoStepFormSecondStep.querySelector(
    ".two-step-email-input",
  );
  const twoStepFormPasswordInput = twoStepFormSecondStep.querySelector(
    ".two-step-password-input",
  );
  const twoStepFormPhoneInput = twoStepFormSecondStep.querySelector(
    ".two-step-phone-input",
  );
  const btnOverlap = twoStepFormSecondStepBtn.querySelector(".disable-overlap");

  const regex =
    /^(?!.*\.\.)[a-zA-Z0-9][a-zA-Z0-9!#$%&'*+/=?^_`{|}~.-]{0,62}[a-zA-Z0-9]@(?:\[(?:\d{1,3}\.){3}\d{1,3}\]|[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?(?:\.[a-zA-Z]{2,})+)$/;

  const currentEmail = () => normalizeEmail(twoStepFormEmailInput.value);

  // Zeruh (email-guard) подтвердил доставляемость? Если сниппета нет — fail-open (true).
  const emailDeliverableOk = () =>
    !(window.EmailGuard && window.EmailGuard.isValid) ||
    window.EmailGuard.isValid(twoStepFormEmailInput);

  const isEmailFieldValid = () => {
    const v = twoStepFormEmailInput.value.trim();
    if (!regex.test(v)) return false;
    // 1) Zeruh: пока не подтвердил доставляемость — false (кнопка выключена).
    if (!emailDeliverableOk()) return false;
    // 2) Занятость (наш API): пока вердикта нет — false; ошибка → fail-open; занята → false.
    const st = getEmailStatus(currentEmail());
    if (!st || st.pending) return false;
    if (st.errored) return true;
    return st.available === true;
  };

  // Проверка занятости почты ещё идёт (формат ок + Zeruh ок, но вердикта занятости нет).
  const isEmailAvailPending = () => {
    if (isPhoneOnlyMode) return false;
    const v = twoStepFormEmailInput.value.trim();
    if (!regex.test(v) || !emailDeliverableOk()) return false;
    const st = getEmailStatus(currentEmail());
    return !st || st.pending;
  };

  // Запустить проверку занятости почты — только если формат ок и Zeruh не против.
  const maybeCheckEmailAvailability = () => {
    if (isPhoneOnlyMode) return;
    const v = twoStepFormEmailInput.value.trim();
    if (!regex.test(v) || !emailDeliverableOk()) return;
    checkEmailAvailability(currentEmail()).then(() =>
      validateInputs("#4ED937", "#ff5530"),
    );
  };

  // Сообщение «этот e-mail нельзя использовать» — только при однозначном «занята».
  const emailAlertEl = document.querySelector(".two-step-email-alert");
  const updateEmailAlert = () => {
    if (!emailAlertEl || isPhoneOnlyMode) return;
    const v = twoStepFormEmailInput.value.trim();
    const st = getEmailStatus(currentEmail());
    const taken =
      regex.test(v) &&
      emailDeliverableOk() &&
      st &&
      !st.pending &&
      !st.errored &&
      st.available === false;
    if (taken) {
      const lang =
        document.documentElement.getAttribute("lang") ||
        localStorage.getItem("preferredLanguage") ||
        "en";
      emailAlertEl.textContent = emailTakenMessage(lang);
      emailAlertEl.classList.remove("hidden");
    } else {
      emailAlertEl.classList.add("hidden");
    }
  };
  const isPasswordFieldValid = () =>
    twoStepFormPasswordInput.value.trim().length >= 6;
  const currentPhoneE164 = () => {
    const dialCode = twoStepiti.getSelectedCountryData().dialCode;
    const digits = twoStepFormPhoneInput.value.trim().replace(/\D/g, "");
    return `+${dialCode}${digits}`;
  };

  const isPhoneFormatValid = () => {
    const countryCode = twoStepiti.getSelectedCountryData().iso2?.toUpperCase();
    const dialCode = twoStepiti.getSelectedCountryData().dialCode;
    const digits = twoStepFormPhoneInput.value.trim().replace(/\D/g, "");
    if (!digits || !countryCode) return false;
    return isValidPhoneNumber(`+${dialCode}${digits}`, countryCode);
  };

  // phone-guard (IPQS) сам e164 собрать не может (separateDialCode прячет код страны),
  // поэтому кормим его готовым номером через data-атрибуты. Кладём ТОЛЬКО когда формат
  // валиден — чтобы сниппет не бил IPQS по неполному вводу. Снимаем, если формат битый.
  // Телефон скрыт — сниппету номер не отдаём, проверять нечего.
  const syncPhoneGuardData = () => {
    if (!isPhoneInputHidden() && isPhoneFormatValid()) {
      const { dialCode, iso2 } = twoStepiti.getSelectedCountryData();
      const digits = twoStepFormPhoneInput.value.trim().replace(/\D/g, "");
      twoStepFormPhoneInput.dataset.pgE164 = `${dialCode}${digits}`;
      twoStepFormPhoneInput.dataset.pgCountry = (iso2 || "").toUpperCase();
    } else {
      delete twoStepFormPhoneInput.dataset.pgE164;
      delete twoStepFormPhoneInput.dataset.pgCountry;
    }
  };

  // IPQS: номер проверен и не плохой. fail-open — если сниппет не загрузился, пропускаем.
  const isPhoneGuardValid = () =>
    !window.PhoneGuard || window.PhoneGuard.isValid(twoStepFormPhoneInput);

  // IPQS-проверка ещё идёт (номер готов, вердикта нет).
  const isPhoneGuardPending = () =>
    !!window.PhoneGuard && window.PhoneGuard.isPending(twoStepFormPhoneInput);

  // Проверка занятости ещё идёт (формат ок, но вердикта нет).
  const isPhonePending = () => {
    if (!isPhoneFormatValid()) return false;
    const st = getPhoneStatus(currentPhoneE164());
    return !st || st.pending;
  };

  // Флаг «IPQS-проверка реально идёт»: ставим на blur (когда запускаем),
  // снимаем на вердикт. Нельзя опираться на isPhoneGuardPending() — он true уже
  // во время ввода (номер валиден по формату, но ещё не проверялся) → спиннер бы
  // крутился постоянно. Здесь — только в момент фактической проверки.
  let isIpqsChecking = false;

  // Реально летит запрос (IPQS или занятость) — для спиннера.
  const isPhoneChecking = () => {
    if (!isPhoneFormatValid()) return false;
    if (isIpqsChecking) return true;
    const st = getPhoneStatus(currentPhoneE164());
    return !!st && st.pending;
  };

  const phoneSpinnerEl = document.querySelector(".two-step-phone-spinner");
  const updatePhoneSpinner = () => {
    if (!phoneSpinnerEl) return;
    phoneSpinnerEl.classList.toggle(
      "hidden",
      isPhoneInputHidden() || !isPhoneChecking(),
    );
  };

  // Полная валидность для гейтинга кнопки: формат ок И номер НЕ занят.
  // Пока проверка идёт / нет данных → false (кнопка выключена, проскочить нельзя).
  // Ошибка проверки (сеть/таймаут/4xx/5xx) → fail-open (не блокируем лид).
  const isPhoneFieldValid = () => {
    if (!isPhoneFormatValid()) return false;
    // IPQS: ждём вердикт; valid:false/active:false → невалиден (кнопка выключена).
    if (isPhoneGuardPending()) return false;
    if (!isPhoneGuardValid()) return false;
    const st = getPhoneStatus(currentPhoneE164());
    if (!st || st.pending) return false;
    if (st.errored) return true;
    return st.available === true;
  };

  // Сообщение «номер нельзя использовать» — показываем только при однозначном «занят».
  const phoneAlertEl = document.querySelector(".two-step-phone-alert");
  const updatePhoneAlert = () => {
    if (!phoneAlertEl) return;
    const st = getPhoneStatus(currentPhoneE164());
    const taken =
      !isPhoneInputHidden() &&
      isPhoneFormatValid() &&
      st &&
      !st.pending &&
      !st.errored &&
      st.available === false;
    if (taken) {
      const lang =
        document.documentElement.getAttribute("lang") ||
        localStorage.getItem("preferredLanguage") ||
        "en";
      phoneAlertEl.textContent = phoneTakenMessage(lang);
      phoneAlertEl.classList.remove("hidden");
    } else {
      phoneAlertEl.classList.add("hidden");
    }
  };

  // Поля, из которых игрок уже уходил (blur). Пересчёт на вводе идёт с
  // нейтральным цветом и раньше красил им ВСЕ невалидные поля шага: печатаешь в
  // почте — уже покрасневший короткий пароль снова фиолетовый (и наоборот).
  // Теперь нейтральный цвет — только у поля, в котором сейчас печатают, и у
  // ещё не тронутых; тронутое невалидное поле остаётся красным.
  const touchedFields = new WeakSet();
  [twoStepFormPhoneInput, twoStepFormEmailInput, twoStepFormPasswordInput].forEach(
    (input) =>
      input?.addEventListener("focusout", () => touchedFields.add(input)),
  );
  const NEUTRAL_COLOR = "#8726FF";
  const ERROR_COLOR = "#ff5530";

  const validateInputs = (validColor, invalidColor) => {
    // Телефон скрыт (гео нет в SMS-списке ГБ) — шаг 2 проходится по почте и
    // паролю, в регистрацию уходит phone="". Пока решения нет, телефон остаётся
    // в списке полей: пустой, он держит кнопку.
    const phoneHidden = isPhoneInputHidden();
    const allFields = isPhoneOnlyMode
      ? [
          { input: twoStepFormPhoneInput, isValid: isPhoneFieldValid() },
          { input: twoStepFormPasswordInput, isValid: isPasswordFieldValid() },
        ]
      : [
          { input: twoStepFormPhoneInput, isValid: isPhoneFieldValid() },
          { input: twoStepFormEmailInput, isValid: isEmailFieldValid() },
          { input: twoStepFormPasswordInput, isValid: isPasswordFieldValid() },
        ];
    const fields = phoneHidden
      ? allFields.filter(({ input }) => input !== twoStepFormPhoneInput)
      : allFields;

    let validCount = 0;
    fields.forEach(({ input, isValid }) => {
      // Во время проверки (занятость или IPQS) — нейтральный цвет, не красный.
      const checkingAvail =
        (input === twoStepFormPhoneInput &&
          (isPhonePending() || isPhoneChecking())) ||
        (input === twoStepFormEmailInput && isEmailAvailPending());
      if (checkingAvail) {
        input.style.color = NEUTRAL_COLOR;
      } else if (isValid) {
        input.style.color = validColor;
      } else {
        const keepError =
          invalidColor === NEUTRAL_COLOR &&
          touchedFields.has(input) &&
          input !== document.activeElement;
        input.style.color = keepError ? ERROR_COLOR : invalidColor;
      }
      if (isValid) validCount++;
    });

    updatePhoneAlert();
    updatePhoneSpinner();
    updateEmailAlert();

    if (validCount === fields.length) {
      const dialCode = twoStepiti.getSelectedCountryData().dialCode;
      const digits = twoStepFormPhoneInput.value.replace(/\D/g, "");
      twoStepFormData.phone = phoneHidden ? "" : `${dialCode}${digits}`;
      twoStepFormData.password = twoStepFormPasswordInput.value;
      twoStepFormData.email = isPhoneOnlyMode
        ? ""
        : twoStepFormEmailInput.value;
      twoStepFormSecondStepBtn.disabled = false;
    } else {
      twoStepFormSecondStepBtn.disabled = true;
    }
  };

  twoStepFormSecondStepBtn.disabled = true;

  const attachListeners = (input) => {
    input.addEventListener("focusout", () =>
      validateInputs("#4ED937", "#ff5530"),
    );
    input.addEventListener("input", () => {
      input.style.color = "#8726FF";
      validateInputs("#4ED937", "#8726FF");
    });
  };
  // Телефон: на blur запускаем проверку занятости, на вердикт — пересчёт кнопки.
  const triggerPhoneCheck = () => {
    if (isPhoneInputHidden()) return;
    syncPhoneGuardData(); // обновить data-pg-e164 до того, как phone-guard прочтёт на blur
    if (isPhoneFormatValid()) {
      checkPhoneAvailability(currentPhoneE164()).then(() =>
        validateInputs("#4ED937", "#ff5530"),
      );
      // IPQS: номер ещё не проверен → сниппет проверит на blur, включаем спиннер.
      if (isPhoneGuardPending()) isIpqsChecking = true;
    }
    validateInputs("#4ED937", "#ff5530"); // мгновенно отразить pending/формат
  };
  twoStepFormPhoneInput.addEventListener("focusout", triggerPhoneCheck);
  twoStepFormPhoneInput.addEventListener("input", () => {
    twoStepFormPhoneInput.style.color = "#8726FF";
    syncPhoneGuardData(); // держим e164 для phone-guard свежим на каждый ввод
    validateInputs("#4ED937", "#8726FF");
  });

  // Решение по телефону пришло, когда игрок уже заполняет шаг 2, — пересчитываем кнопку.
  window.addEventListener("phoneInput:decided", () => {
    if (
      [twoStepFormPhoneInput, twoStepFormEmailInput, twoStepFormPasswordInput].some(
        (input) => input?.value,
      )
    ) {
      validateInputs("#4ED937", "#8726FF");
    }
  });

  // phone-guard (IPQS): вердикт пришёл — гасим спиннер, пересчитываем кнопку.
  twoStepFormPhoneInput.addEventListener("phoneguard:result", () => {
    isIpqsChecking = false;
    validateInputs("#4ED937", "#ff5530");
  });
  attachListeners(twoStepFormPasswordInput);
  if (!isPhoneOnlyMode) attachListeners(twoStepFormEmailInput);

  // email-guard: вердикт Zeruh приходит асинхронно (после blur) — пересчитываем
  // заливку и блок кнопки, чтобы они отражали реальную валидность почты.
  // Плюс крутим спиннер в инпуте, пока идёт проверка (улучшение UX).
  if (!isPhoneOnlyMode) {
    const emailSpinner = twoStepFormSecondStep.querySelector(
      ".two-step-email-spinner",
    );
    const showSpinner = () => emailSpinner?.classList.remove("hidden");
    const hideSpinner = () => emailSpinner?.classList.add("hidden");

    // После blur синтаксически валидная почта уходит в Zeruh (isPending) —
    // показываем спиннер, пока не придёт вердикт.
    twoStepFormEmailInput.addEventListener("focusout", () => {
      if (window.EmailGuard?.isPending?.(twoStepFormEmailInput)) showSpinner();
    });
    // Правка поля = активной проверки нет → прячем (перезапустится на blur).
    twoStepFormEmailInput.addEventListener("input", hideSpinner);

    twoStepFormEmailInput.addEventListener("emailguard:result", () => {
      // Прячем спиннер только когда вердикт реально получен (не на
      // промежуточном синхронном setState до ответа Zeruh).
      if (!window.EmailGuard?.isPending?.(twoStepFormEmailInput)) hideSpinner();
      validateInputs("#4ED937", "#ff5530");
    });
  }

  // Проверка занятости почты (наш API) — отдельным блоком, чтобы не пересекаться
  // с email-guard-блоком выше при мерже с main.
  if (!isPhoneOnlyMode) {
    twoStepFormEmailInput.addEventListener("emailguard:result", () => {
      maybeCheckEmailAvailability(); // Zeruh подтвердил → запускаем проверку занятости
      validateInputs("#4ED937", "#ff5530");
    });
    // Фолбэк, если email-guard не загрузился: запустить занятость на blur.
    twoStepFormEmailInput.addEventListener(
      "focusout",
      maybeCheckEmailAvailability,
    );
  }

  twoStepFormPhoneInput.addEventListener("countrychange", () => {
    syncPhoneGuardData();
    validateInputs("#4ED937", "#8726FF");
  });

  // Перевести уже показанные сообщения «занято» (телефон/почта) при смене языка
  // сайта (язык меняется через атрибут <html lang>, у алертов нет data-translate).
  // Хинт IPQS рисует сам сниппет своим языком — на смену языка прогоняем verify
  // заново (вердикт берётся из кэша → showError перерисует текст на новом языке).
  new MutationObserver(() => {
    updatePhoneAlert();
    updateEmailAlert();
    if (
      window.PhoneGuard &&
      twoStepFormPhoneInput.getAttribute("data-pg-state") === "blocked"
    ) {
      window.PhoneGuard.verify(twoStepFormPhoneInput);
    }
  }).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["lang"],
  });

  // Фейловер: если на blur API не ответил за таймаут (fail-open включил кнопку),
  // добиваем проверку занятости (телефон и/или почта) на клике «Далее».
  // Регистрируется раньше глобального advance-хендлера → при блоке его перебивает.
  const isDefinitive = (st) =>
    !!st && !st.pending && !st.errored && typeof st.available === "boolean";

  twoStepFormSecondStepBtn.addEventListener("click", async (e) => {
    // Телефон скрыт — проверять нечего, переход держит только почта.
    const needPhone =
      !isPhoneInputHidden() &&
      isPhoneFormatValid() &&
      !isDefinitive(getPhoneStatus(currentPhoneE164()));
    const needEmail =
      !isPhoneOnlyMode &&
      regex.test(twoStepFormEmailInput.value.trim()) &&
      emailDeliverableOk() &&
      !isDefinitive(getEmailStatus(currentEmail()));

    if (!needPhone && !needEmail) return; // вердикты есть → глобальный хендлер пускает

    // Однозначного ответа нет → придержать переход и перечекнуть.
    e.preventDefault();
    e.stopImmediatePropagation();
    const tasks = [];
    if (needPhone) tasks.push(checkPhoneAvailability(currentPhoneE164()));
    if (needEmail) tasks.push(checkEmailAvailability(currentEmail()));
    validateInputs("#4ED937", "#ff5530"); // показать pending (спиннер телефона)
    await Promise.all(tasks);
    validateInputs("#4ED937", "#ff5530"); // обновить алерты/кнопку по вердиктам

    const phoneTaken =
      !isPhoneInputHidden() &&
      getPhoneStatus(currentPhoneE164())?.available === false;
    const emailTaken =
      !isPhoneOnlyMode && getEmailStatus(currentEmail())?.available === false;
    if (!phoneTaken && !emailTaken) {
      // ничего не занято (свободно или снова не дозвонились → fail-open) → переходим
      initialStep++;
      showStep(initialStep);
    }
    // занято → остаёмся на шаге: алерт показан, кнопка станет disabled
  });

  // Show password
  const passwordShowBtn = twoStepFormSecondStep.querySelector(
    ".two-step-password-show-btn",
  );
  passwordShowBtn.addEventListener("click", () => {
    let img = passwordShowBtn.querySelector("img");
    if (twoStepFormPasswordInput.type === "password") {
      twoStepFormPasswordInput.type = "text";
      img.setAttribute(
        "src",
        CDN + "/graphic/landings/twoStepFormImages/password-hide-icon.svg",
      );
    } else {
      twoStepFormPasswordInput.type = "password";
      img.setAttribute(
        "src",
        CDN + "/graphic/landings/twoStepFormImages/password-show-icon.svg",
      );
    }
  });
}

const validateStringInput = (input) => {
  return input.trim().replace(/\s+/g, " ");
};

// | STEP 3 -- FIRST NAME, LAST NAME, DATE, GENDER
const twoStepFormThirdStep = document.querySelector(".two-step-form-step-3");
if (twoStepFormThirdStep) {
  const firstName = twoStepFormThirdStep.querySelector(
    ".two-step-first-name-input",
  );
  const lastName = twoStepFormThirdStep.querySelector(
    ".two-step-last-name-input",
  );
  const twoStepBirthdayInput = twoStepFormThirdStep.querySelector(
    ".two-step-birthday-input",
  );

  const twoStepBirthdayAlert = document.querySelector(
    ".two-step-birthday-alert",
  );
  const twoStepBirthdayAlertInvalid = document.querySelector(
    ".two-step-birthday-alert-invalid",
  );

  const nextBtn = twoStepFormThirdStep.querySelector(".next-step-btn");
  const btnOverlap = twoStepFormThirdStep.querySelector(".disable-overlap");

  let isValidDate;
  let isValidAge;

  const minBirthDate = new Date();
  minBirthDate.setFullYear(minBirthDate.getFullYear() - 100);

  // По умолчанию flatpickr цепляется к инпуту, а инпут здесь — средняя колонка
  // грида: он обрывается левее иконки календаря, и всплывашка со стрелкой
  // уезжала от неё (заметно на Android). Якорим на всю строку поля — тогда край
  // календаря совпадает с краем поля, а стрелку доводим до центра иконки в CSS
  // (.flatpickr-calendar.arrowRight::before).
  const calendar = flatpickr(twoStepBirthdayInput, {
    allowInput: true,
    dateFormat: "d.m.Y",
    maxDate: "today",
    minDate: minBirthDate,
    disableMobile: true,
    positionElement: twoStepBirthdayInput.closest(".two-step-birthday-wrapper"),
  });

  // В RTL иконка переезжает в левый край поля — вместе с ней и точка привязки.
  const syncCalendarPosition = () => {
    calendar.set(
      "position",
      document.documentElement.dir === "rtl" ? "auto left" : "auto right",
    );
  };
  syncCalendarPosition();
  window.addEventListener("lang:changed", syncCalendarPosition);

  document
    .querySelector(".two-step-birthday-btn")
    .addEventListener("click", () => {
      calendar.open();
    });

  twoStepBirthdayInput.addEventListener("focus", () => {
    calendar.close();
  });

  twoStepBirthdayInput.addEventListener("input", function (e) {
    let value = twoStepBirthdayInput.value.replace(/\D/g, ""); // Remove non-numeric characters

    if (value.length > 8) value = value.slice(0, 8); // Limit input to 8 digits

    let formattedValue = "";

    if (value.length > 0) formattedValue += value.slice(0, 2);
    if (value.length > 2) formattedValue += "." + value.slice(2, 4);
    if (value.length > 4) formattedValue += "." + value.slice(4, 8);

    twoStepBirthdayInput.value = formattedValue;

    if (value.length >= 8) {
      calendar.setDate(formattedValue);
      calendar.close();
    }

    if (formattedValue.length === 10) {
      // Validate when input is fully entered
      const dateParts = formattedValue.split(".");
      const day = parseInt(dateParts[0], 10);
      const month = parseInt(dateParts[1], 10);
      const year = parseInt(dateParts[2], 10);

      // Convert to ISO format (YYYY-MM-DD)
      const isoDate = convertToISODate(year, month, day);
      twoStepFormData.birthday = isoDate;

      function convertToISODate(year, month, day) {
        const date = new Date(Date.UTC(year, month - 1, day));
        return date.toISOString().split("T")[0];
      }

      const currentYear = new Date().getFullYear(); // ✅ Added to get the current year for validation
      isValidDate = validateDate(day, month, year);

      // ✅ If the year is in the future, mark as an invalid date but prevent age validation
      if (year > currentYear) {
        isValidDate = false;
        isValidAge = true; // ✅ Prevents the "must be 18+" error when year > current year
      } else if (currentYear - year > 100) {
        isValidDate = false;
        isValidAge = true;
      } else {
        isValidAge = validateAge(year, month, day); // ✅ Only validate age if date is valid and in the past
      }

      // ✅ Adjusted error display logic
      if (!isValidDate) {
        twoStepBirthdayAlertInvalid.classList.remove("hidden");
        twoStepBirthdayAlert.classList.add("hidden");
      } else if (!isValidAge) {
        twoStepBirthdayAlertInvalid.classList.add("hidden");
        twoStepBirthdayAlert.classList.remove("hidden");
      } else {
        twoStepBirthdayAlertInvalid.classList.add("hidden");
        twoStepBirthdayAlert.classList.add("hidden");
      }
    }
  });

  function validateDate(day, month, year) {
    const date = new Date(year, month - 1, day);
    return (
      date.getFullYear() === year &&
      date.getMonth() === month - 1 &&
      date.getDate() === day
    );
  }

  function validateAge(year, month, day) {
    const currentDate = new Date();
    const birthDate = new Date(year, month - 1, day);

    let age = currentDate.getFullYear() - birthDate.getFullYear();
    const m = currentDate.getMonth() - birthDate.getMonth();

    if (m < 0 || (m === 0 && currentDate.getDate() < birthDate.getDate())) {
      age--; // Если еще не был день рождения в текущем году
    }

    return age >= 18; // Проверяем, что возраст 18 или больше
  }

  // Validation
  nextBtn.disabled = true;

  const inputValidations = [
    {
      input: firstName,
      condition: (value) => value !== "", // First name must not be empty
    },
    {
      input: lastName,
      condition: (value) => value !== "", // Last name must not be empty
    },
    {
      input: twoStepBirthdayInput,
      condition: (value) => value.length === 10 && isValidDate && isValidAge, // Valid date (YYYY-MM-DD)
    },
  ];

  const validateInputs = () => {
    let validCount = 0; // Counter for valid inputs
    const totalInputs = inputValidations.length;

    // Validate each input
    inputValidations.forEach(({ input, condition }) => {
      const isValid = condition(input.value.trim()); // Check validity
      input.style.color = isValid ? "#41D937" : "#ff0000"; // Apply text color
      if (isValid) validCount++;
    });

    const percentage = (validCount / totalInputs) * 100;

    if (percentage === 100) {
      nextBtn.disabled = false;
      twoStepFormData.firstName = validateStringInput(firstName.value);
      twoStepFormData.lastName = validateStringInput(lastName.value);

      twoStepFormData.gender = document.querySelector(
        'input[name="gender"]:checked',
      ).value;
    } else {
      nextBtn.disabled = true;
    }
  };

  // Attach focusout event listener to each input
  inputValidations.forEach(({ input }) => {
    input.addEventListener("focusout", validateInputs);
  });
  inputValidations.forEach(({ input }) => {
    input.addEventListener("input", () => {
      validateInputs();
    });
  });

  // GENDER CHECKBOXES
  const genderCheckboxInputs = document.querySelectorAll(
    ".gender-checkbox-input",
  );

  genderCheckboxInputs.forEach((input) => {
    if (input) {
      input.addEventListener("change", () => {
        twoStepFormData.gender = input.value;
      });
    }
  });
}

// | STEP 4 -- FIRST NAME, LAST NAME, DATE, GENDER
const twoStepFormFourthStep = document.querySelector(".two-step-form-step-4");
if (twoStepFormFourthStep) {
  // ? Country
  const twoStepAppliedCountryInput = twoStepFormFourthStep.querySelector(
    ".two-step-country-input",
  );
  const twoStepAppliedCountryImage = twoStepFormFourthStep.querySelector(
    ".two-step-country-image",
  );
  const twoStepCountryWrapper = twoStepFormFourthStep.querySelector(
    ".two-step-country-wrapper",
  );
  const twoStepCountryButton = twoStepFormFourthStep.querySelector(
    ".two-step-country-button",
  );
  const twoStepCountryDropdown = twoStepFormFourthStep.querySelector(
    ".two-step-country-drowpdown",
  );
  const twoStepCountryList = twoStepCountryDropdown.querySelector(
    ".two-step-country-list",
  );
  const twoStepCountryListItems = twoStepCountryDropdown.querySelectorAll(
    ".two-step-country-list-item",
  );
  const twoStepCountrySearchInput = twoStepCountryDropdown.querySelector(
    ".two-step-country-search-input",
  );

  const headerlogoFlag = document.querySelector(".header-logo-flag");

  // Имя страны пишем и свойством, и атрибутом. Атрибут value — это значение
  // поля ПО УМОЛЧАНИЮ, и именно к нему браузер откатывает контрол, состояние
  // которого не запоминал (autocomplete="off" мы поставили сами). При
  // возврате «Назад» откат прилетал поверх записанного скриптом: флаг
  // оставался на месте (это <img>), а имя рядом пропадало. С атрибутом
  // откатывать теперь некуда — по умолчанию там та же страна.
  const setCountryInputValue = (name) => {
    twoStepAppliedCountryInput.setAttribute("value", name);
    twoStepAppliedCountryInput.value = name;
  };

  // Dropdown visibility toggle
  twoStepCountryButton.addEventListener("click", () => {
    twoStepCountryDropdown.classList.toggle("hidden");
  });
  document.addEventListener("click", (event) => {
    if (!twoStepCountryWrapper.contains(event.target)) {
      // If the click is outside the dropdown and wrapper, hide the dropdown
      twoStepCountryDropdown.classList.add("hidden");
    }
  });

  // Клавиатура: список открывается, и фокус сразу уходит в поиск — можно
  // печатать название страны, стрелками выбрать, Enter применить.
  const countryKeyboard = enableKeyboardSelect({
    root: twoStepCountryWrapper,
    trigger: twoStepAppliedCountryInput,
    getItems: () => [
      ...twoStepCountryList.querySelectorAll(".two-step-country-list-item"),
    ],
    getSelected: (items) =>
      items.find(
        (item) => item.getAttribute("countryCode") === twoStepFormData.country,
      ),
    isOpen: () => !twoStepCountryDropdown.classList.contains("hidden"),
    open: () => twoStepCountryDropdown.classList.remove("hidden"),
    close: () => twoStepCountryDropdown.classList.add("hidden"),
    onOpen: () => twoStepCountrySearchInput.focus({ preventScroll: true }),
  });

  // Choosing country from dropdown
  // страну игрок мог выбрать сам — поздний ответ гео её тогда не трогает
  let isCountryPickedByUser = false;

  twoStepCountryList.addEventListener("click", (event) => {
    const item = event.target.closest(".two-step-country-list-item"); // Replace with your item class or selector
    if (item) {
      isCountryPickedByUser = true;
      const countryCode = item.getAttribute("countryCode");
      const name = item.querySelector("span")?.textContent || "No name found";
      const imageUrl = item.querySelector("img")?.src || "No image found";
      setCountryInputValue(name);
      twoStepAppliedCountryImage.src = imageUrl;
      twoStepAppliedCountryImage.alt = name;
      twoStepCountryDropdown.classList.add("hidden");
      twoStepFormData.country = countryCode;
      applyCountryAddressRules(countryCode);
      validateInputs1("#4ED937", "#8726FF");
    }
  });

  // Apply detected country
  const applyDetectedCountry = async () => {
    const locationData = geoData;
    applyCountryAddressRules(locationData.countryCode);

    const mathedCountry = countryFlags.find((country) => {
      return (
        country.slug.toLowerCase() === locationData.countryCode.toLowerCase()
      );
    });
    if (mathedCountry) {
      setCountryInputValue(mathedCountry.name);
      twoStepAppliedCountryImage.src =
        CDN + `/graphic/flags/flag-${mathedCountry.slug}.svg`;
      twoStepAppliedCountryImage.alt = mathedCountry.name;
      headerlogoFlag.src =
        CDN + `/graphic/flags/flag-${mathedCountry.slug}.svg`;
      headerlogoFlag.alt = mathedCountry.name;
      headerlogoFlag.classList.remove("hidden");
      twoStepFormData.country = mathedCountry.slug.toUpperCase();
    }
  };

  // страна и валюта проставляются, когда доедет гео — форма к этому моменту скрыта
  geoReady.then(applyDetectedCountry);

  // первый запрос гео отвалился по таймауту и ленд встал на дефолт PL — ответ
  // приехал позже, переставляем страну, пока игрок не выбрал её сам
  window.addEventListener("geo:refined", () => {
    if (isCountryPickedByUser) return;
    applyDetectedCountry();
  });
  // Adding countries to dropdown

  // последний поисковый запрос: нужен, чтобы перерисовать список после смены
  // языка — заглушка «страна не найдена» переводится вместе со страницей
  let countryFilter = "";

  const renderCountries = (filter = "") => {
    countryFilter = filter;
    twoStepCountryList.innerHTML = ""; // Clear existing list

    // Filter countries based on the search input
    const filteredCountries = countryFlags.filter((country) =>
      country.name.toLowerCase().includes(filter.toLowerCase()),
    );

    // Render each country in the filtered list
    filteredCountries.forEach((country) => {
      const listItem = document.createElement("li");
      listItem.setAttribute("countryCode", country.slug.toLocaleUpperCase());
      listItem.className =
        "two-step-country-list-item cursor-pointer flex items-center gap-[5px] border-b border-[#755EEB]/30 py-[10px]";

      const img = document.createElement("img");
      img.className =
        "pointer-events-none h-6 w-6 rounded-full overflow-hidden object-contain";
      img.width = 24;
      img.height = 24;
      // список стран скрыт до открытия дропдауна — не тянем ~200 флагов на старте
      img.loading = "lazy";
      img.decoding = "async";
      img.src = CDN + `/graphic/flags/flag-${country.slug}.svg`;
      img.alt = country.name;

      const span = document.createElement("span");
      span.className =
        "pointer-events-none text-base font-bold tracking-[-0.02em] text-[#1c1c1c]";
      span.textContent = country.name;

      listItem.appendChild(img);
      listItem.appendChild(span);
      twoStepCountryList.appendChild(listItem);
    });

    // If no countries match the search, show a message
    if (filteredCountries.length === 0) {
      const noResult = document.createElement("li");
      noResult.className = "two-step-country-empty";
      // t() объявлена ниже по файлу и на первом рендере ещё недоступна,
      // поэтому берём словарь напрямую
      const lang = document.documentElement.getAttribute("lang") || "en";
      noResult.textContent = translate(lang, "countryNotFound");
      twoStepCountryList.appendChild(noResult);
    }
  };

  window.addEventListener("lang:changed", () => renderCountries(countryFilter));

  // Event listener for the search input
  twoStepCountrySearchInput.addEventListener("input", (e) => {
    renderCountries(e.target.value);
    // Список перерисован: подсветка встаёт на первую найденную страну, и Enter
    // сразу её выбирает.
    countryKeyboard.highlightFirst();
  });

  // Initial render
  renderCountries();

  // ? REGION DROPDOWN — список регионов для AU, IT и IE. Поиска нет: списки
  // короткие, а самый длинный (107 итальянских провинций) листается.
  const twoStepRegionWrapper = twoStepFormFourthStep.querySelector(
    ".two-step-region-wrapper",
  );
  const twoStepRegionButton = twoStepFormFourthStep.querySelector(
    ".two-step-region-button",
  );
  const twoStepRegionDropdown = twoStepFormFourthStep.querySelector(
    ".two-step-region-drowpdown",
  );
  const twoStepRegionList = twoStepFormFourthStep.querySelector(
    ".two-step-region-list",
  );
  const twoStepRegionInput = twoStepFormFourthStep.querySelector(
    ".two-step-region-input",
  );

  if (twoStepRegionButton && twoStepRegionDropdown && twoStepRegionList) {
    // Регион часто стоит внизу формы (AU, IE). Открытый вниз список вылезал за
    // видимую часть оверлея: появлялся лишний скролл, а низ списка обрезался.
    // Поэтому при открытии меряем место под полем и над ним и выбираем сторону,
    // а высоту списка ужимаем под доступное место.
    const REGION_LIST_MAX_HEIGHT = 236;
    const REGION_LIST_MIN_HEIGHT = 150;
    const REGION_DROPDOWN_EDGE_GAP = 12;
    // top-[120%] у выпадающего блока: отступ от поля — 20% его высоты.
    const REGION_DROPDOWN_OFFSET = 0.2;

    const positionRegionDropdown = () => {
      const overlay = twoStepRegionWrapper.closest(".two-step-overlay");
      const bounds = overlay?.getBoundingClientRect();
      const visibleTop = Math.max(bounds?.top ?? 0, 0);
      const visibleBottom = Math.min(
        bounds?.bottom ?? window.innerHeight,
        window.innerHeight,
      );

      const field = twoStepRegionWrapper.getBoundingClientRect();
      const offset = field.height * REGION_DROPDOWN_OFFSET;
      const spaceBelow =
        visibleBottom - field.bottom - offset - REGION_DROPDOWN_EDGE_GAP;
      const spaceAbove =
        field.top - visibleTop - offset - REGION_DROPDOWN_EDGE_GAP;

      twoStepRegionList.style.maxHeight = "";
      const padding =
        twoStepRegionDropdown.offsetHeight - twoStepRegionList.offsetHeight;
      const needed =
        Math.min(twoStepRegionList.scrollHeight, REGION_LIST_MAX_HEIGHT) +
        padding;

      const openUp = spaceBelow < needed && spaceAbove > spaceBelow;
      const space = openUp ? spaceAbove : spaceBelow;

      twoStepRegionDropdown.style.top = openUp ? "auto" : "";
      twoStepRegionDropdown.style.bottom = openUp ? "120%" : "";
      twoStepRegionList.style.maxHeight = `${Math.max(
        Math.min(REGION_LIST_MAX_HEIGHT, space - padding),
        REGION_LIST_MIN_HEIGHT,
      )}px`;
    };

    const isRegionDropdownOpen = () =>
      !twoStepRegionDropdown.classList.contains("hidden");

    twoStepRegionButton.addEventListener("click", () => {
      twoStepRegionDropdown.classList.toggle("hidden");
      if (isRegionDropdownOpen()) positionRegionDropdown();
    });

    window.addEventListener("resize", () => {
      if (isRegionDropdownOpen()) positionRegionDropdown();
    });

    document.addEventListener("click", (event) => {
      if (!twoStepRegionWrapper.contains(event.target)) {
        twoStepRegionDropdown.classList.add("hidden");
      }
    });

    twoStepRegionList.addEventListener("click", (event) => {
      const item = event.target.closest(".two-step-state-list-item");
      if (!item) return;

      const name = item.textContent;
      twoStepRegionInput.value = name;
      twoStepFormData.state = name;
      // Дальше подстановка по индексу не трогает выбор игрока.
      regionChosenManually = true;
      twoStepRegionDropdown.classList.add("hidden");
      validateInputs1("#4ED937", "#8726FF");
    });

    enableKeyboardSelect({
      root: twoStepRegionWrapper,
      trigger: twoStepRegionInput,
      getItems: () => [
        ...twoStepRegionList.querySelectorAll(".two-step-state-list-item"),
      ],
      getSelected: (items) =>
        items.find((item) => item.textContent === twoStepFormData.state),
      isOpen: isRegionDropdownOpen,
      open: () => {
        twoStepRegionDropdown.classList.remove("hidden");
        positionRegionDropdown();
      },
      close: () => twoStepRegionDropdown.classList.add("hidden"),
    });
  }

  // ? VALIDATION
  const submitBtn = twoStepFormFourthStep.querySelector(".submit-btn");
  const btnOverlap = twoStepFormFourthStep.querySelector(".disable-overlap");
  const twoStepCityInput = twoStepFormFourthStep.querySelector(
    ".two-step-city-input",
  );
  const twoStepStreetInput = twoStepFormFourthStep.querySelector(
    ".two-step-street-input",
  );
  const twoStepHouseInput = twoStepFormFourthStep.querySelector(
    ".two-step-house-input",
  );
  const twoStepApartmentInput = twoStepFormFourthStep.querySelector(
    ".two-step-apartment-input",
  );
  const twoStepZipcodeInput = twoStepFormFourthStep.querySelector(
    ".two-step-zipcode-input",
  );

  // Авто-форматирование индекса по стране (вставка дефиса/пробела, верхний регистр).
  twoStepZipcodeInput.addEventListener("input", () => {
    const formatted = formatPostalCode(
      twoStepFormData.country,
      twoStepZipcodeInput.value,
    );
    if (formatted !== twoStepZipcodeInput.value) {
      twoStepZipcodeInput.value = formatted;
      twoStepZipcodeInput.setSelectionRange(formatted.length, formatted.length);
    }

    applyRegionFromPostalCode(twoStepZipcodeInput.value);
  });

  const twoStepStateInput = twoStepFormFourthStep.querySelector(
    ".two-step-state-input",
  );

  // State/Province — обычный текстовый инпут (необязательный): пишем в payload.
  twoStepStateInput.addEventListener("input", () => {
    twoStepFormData.state = validateStringInput(twoStepStateInput.value);
  });

  // Apartment / Suite — тоже необязательный и в inputValidations1 не входит, а
  // в twoStepFormData он попадал только из validateInputs1, которую дёргают
  // события ОБЯЗАТЕЛЬНЫХ полей. Стёр квартиру последним действием перед
  // сабмитом — пересчёта не было, и в /register уходило старое значение.
  // Пишем на каждый ввод, как у State.
  twoStepApartmentInput.addEventListener("input", () => {
    twoStepFormData.apartment = validateStringInput(twoStepApartmentInput.value);
  });

  submitBtn.disabled = true;

  // Индекс считаем дописанным, когда его длина не меньше примера для страны —
  // до этого не красим ошибку, чтобы не краснеть на каждом введённом символе.
  const isZipcodeComplete = (value) => {
    const spec = getPostalCodeFormat(twoStepFormData.country);
    return value.length >= (spec?.example ? spec.example.length : 2);
  };

  // REQUIRED — индекс обязателен и должен совпадать с форматом страны;
  // OPTIONAL — можно оставить пустым, но заполненный проверяем по формату;
  // HIDDEN — поля нет, сабмит не блокируем.
  const isZipcodeValid = (value) =>
    postalCodeMode === "hidden" ||
    (postalCodeMode === "optional" && value === "") ||
    validatePostalCodeFormat(twoStepFormData.country, value);

  // Красный текст в поле появляется уже при вводе, а подпись с ошибкой — когда
  // игрок уходит с поля: иначе она мигала бы на каждом недобранном символе.
  const zipcodeAlert = twoStepFormFourthStep.querySelector(
    ".two-step-zipcode-alert",
  );

  twoStepZipcodeInput.addEventListener("focusout", () => {
    const value = twoStepZipcodeInput.value.trim();

    zipcodeAlert?.classList.toggle(
      "hidden",
      value === "" || isZipcodeValid(value),
    );
  });

  // правка поля = ошибка уже неактуальна, покажем заново на выходе
  twoStepZipcodeInput.addEventListener("input", () =>
    zipcodeAlert?.classList.add("hidden"),
  );

  const inputValidations1 = [
    {
      input: twoStepCityInput,
      condition: (value) => value !== "",
    },
    {
      input: twoStepStreetInput,
      condition: (value) => value !== "",
    },
    {
      // В IE и IS номер дома необязателен — там дома бывают без номера.
      input: twoStepHouseInput,
      condition: (value) => !houseNumberRequired || value !== "",
    },
    {
      // Регион из списка (AU, IT, IE) обязателен: без него адрес неполный и
      // его не примут PSP и KYC. В остальных режимах поля либо нет, либо оно
      // необязательное — сабмит не блокируем.
      input: twoStepRegionInput,
      condition: (value) => regionMode !== "select" || value !== "",
      // Это селект, а не текстовое поле: выбранное значение держит свой цвет
      // из разметки (#755EEB — как у выбранных страны и валюты), зелёным/
      // красным от валидации его не красим. Валидность по-прежнему считаем.
      keepColor: true,
    },
    {
      input: twoStepZipcodeInput,
      condition: isZipcodeValid,
      // Ошибку подсвечиваем красным сразу при вводе, а не только по focusout.
      liveInvalid: (value) => value !== "" && isZipcodeComplete(value),
    },
  ];

  // Как на шаге 2: тронутое (blur) невалидное поле не гаснет в фиолетовый,
  // пока игрок печатает в соседнем.
  const touchedAddressFields = new WeakSet();
  inputValidations1.forEach(({ input }) =>
    input.addEventListener("focusout", () => touchedAddressFields.add(input)),
  );

  const validateInputs1 = (validColor, invalidColor) => {
    let validCount = 0;
    const totalInputs = inputValidations1.length;

    // Validate each input
    inputValidations1.forEach(({ input, condition, liveInvalid, keepColor }) => {
      const value = input.value.trim();
      const isValid = condition(value); // Check validity
      if (keepColor) {
        input.style.color = ""; // цвет из класса разметки
        if (isValid) validCount++;
        return;
      }
      // liveInvalid — поля, где ошибка красная даже во время ввода.
      const keepError =
        invalidColor === "#8726FF" &&
        touchedAddressFields.has(input) &&
        input !== document.activeElement;
      const errorColor =
        !isValid && (liveInvalid?.(value) || keepError) ? "#ff5530" : invalidColor;
      input.style.color = isValid ? validColor : errorColor; // Apply text color
      if (isValid) validCount++;
    });

    const percentage = (validCount / totalInputs) * 100;

    if (percentage === 100) {
      submitBtn.disabled = false;
      twoStepFormData.city = validateStringInput(twoStepCityInput.value);
      twoStepFormData.street = validateStringInput(twoStepStreetInput.value);
      twoStepFormData.houseNumber = validateStringInput(
        twoStepHouseInput.value,
      );
      twoStepFormData.apartment = validateStringInput(
        twoStepApartmentInput.value,
      );
      twoStepFormData.zipCode = validateStringInput(twoStepZipcodeInput.value);
    } else {
      submitBtn.disabled = true;
    }
  };

  inputValidations1.forEach(({ input }) => {
    input.addEventListener("focusout", () =>
      validateInputs1("#4ED937", "#ff5530"),
    );
  });

  inputValidations1.forEach(({ input, liveInvalid, keepColor }) => {
    input.addEventListener("input", () => {
      validateInputs1("#4ED937", "#8726FF");
      // Поля с liveInvalid оставляем с цветом от валидации — не гасим красный.
      if (!liveInvalid && !keepColor) input.style.color = "#8726FF";
    });
  });

  // Postal Code hint: hover — десктоп (CSS), тап — мобилка (toggle).
  const zipcodeInfoBtn = twoStepFormFourthStep.querySelector(
    ".two-step-zipcode-info",
  );
  const zipcodeTooltip = twoStepFormFourthStep.querySelector(
    ".two-step-zipcode-tooltip",
  );
  if (zipcodeInfoBtn && zipcodeTooltip) {
    zipcodeInfoBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const isOpen = zipcodeTooltip.classList.toggle("is-visible");
      zipcodeInfoBtn.setAttribute("aria-expanded", String(isOpen));
    });

    document.addEventListener("click", (e) => {
      if (!zipcodeInfoBtn.contains(e.target)) {
        zipcodeTooltip.classList.remove("is-visible");
        zipcodeInfoBtn.setAttribute("aria-expanded", "false");
      }
    });
  }
}

// | COUNTDOWN
// Пять минут на заполнение формы. Отсчёт переживает рефреш: в localStorage
// лежит не остаток, а момент окончания — поэтому вкладку можно закрыть и
// вернуться, время всё равно уйдёт. Дойдя до нуля, таймер замирает.
const TIMER_SECONDS = 5 * 60;
const TIMER_KEY = "c2TimerDeadline";

// с этой отметки таймер краснеет
const TIMER_URGENT_SECONDS = 90;

const timerBox = document.querySelector(".two-step-timer");
const timerValue = document.querySelector(".two-step-timer-value");

let timerId = null;

const readDeadline = () => {
  let stored = null;

  try {
    stored = Number.parseInt(localStorage.getItem(TIMER_KEY), 10);
  } catch {}

  if (Number.isFinite(stored)) return stored;

  const deadline = Date.now() + TIMER_SECONDS * 1000;

  try {
    localStorage.setItem(TIMER_KEY, String(deadline));
  } catch {
    // приватный режим — таймер просто не переживёт рефреш
  }

  return deadline;
};

const startTimer = () => {
  if (!timerValue || timerId) return;

  const deadline = readDeadline();

  // считаем от метки, а не вычитаем по секунде: в фоновой вкладке
  // setInterval тормозят, и остаток бы «отстал»
  const secondsLeft = () =>
    Math.max(0, Math.round((deadline - Date.now()) / 1000));

  const render = () => {
    const left = secondsLeft();
    const minutes = Math.floor(left / 60);
    const seconds = String(left % 60).padStart(2, "0");

    timerValue.textContent = `${minutes}:${seconds}`;

    // иконка рисуется currentColor, так что красит её тот же класс
    timerBox?.classList.toggle("is-urgent", left <= TIMER_URGENT_SECONDS);

    return left;
  };

  if (render() === 0) return;

  timerId = window.setInterval(() => {
    if (render() > 0) return;

    window.clearInterval(timerId);
    timerId = null;
  }, 1000);
};

// Новая игровая сессия — отсчёт начинается заново: убираем старый дедлайн,
// гасим тикающий интервал и возвращаем табло к исходному времени. Сам таймер
// запустится позже, когда форма откроется с выигрышем.
window.addEventListener("c2:session-started", () => {
  try {
    localStorage.removeItem(TIMER_KEY);
  } catch {}

  if (timerId) {
    window.clearInterval(timerId);
    timerId = null;
  }

  timerBox?.classList.remove("is-visible", "is-urgent");

  if (timerValue) {
    const minutes = Math.floor(TIMER_SECONDS / 60);
    const seconds = String(TIMER_SECONDS % 60).padStart(2, "0");
    timerValue.textContent = `${minutes}:${seconds}`;
  }
});

// | FORM HEADING
// Общий заголовок над формой: показывает выигрыш из сессии игры и меняет
// подпись на каждом шаге. Заголовки внутри шагов убраны.
const headingTitle = document.querySelector(".two-step-heading-title");
const headingSpins = document.querySelector(".two-step-heading-spins");
const headingSubtitle = document.querySelector(".two-step-heading-subtitle");

// язык ставит language.js в <html lang>; на английский падаем, если ключа нет
const t = (key) => {
  const lang = document.documentElement.getAttribute("lang") || "en";
  return translate(lang, key);
};

const fill = (template, values) =>
  template.replace(/\{(\w+)\}/g, (_, name) => values[name] ?? "");

const getCurrencySymbol = (code) =>
  countryCurrencyData.find((data) => data.countryCurrency === code)
    ?.countryCurrencySymbol || "";

// плашка над кнопкой: сумма и остаток фриспинов. В сценарии истёкшей сессии
// выигрыша нет — показываем только фриспины, без нулевой суммы.
const renderReserved = (values) => {
  const key = isExpiredFlow ? "reservedBalanceSpins" : "reservedBalance";
  const html = fill(t(key), values);

  document.querySelectorAll(".two-step-reserved-text").forEach((el) => {
    el.innerHTML = html;
  });
};

// на всех шагах кнопка показывает сумму выигрыша; в сценарии истёкшей сессии
// суммы нет вовсе — там просто «Continue»
const renderButtons = (values) => {
  const text = isExpiredFlow
    ? t("continueBtn")
    : fill(t("continueSaveBtn"), values);

  document.querySelectorAll(".two-step-next-btn-text").forEach((el) => {
    el.textContent = text;
  });

  // на последнем шаге кнопка ведёт обратно в игру, без суммы
  document.querySelectorAll(".two-step-submit-btn-text").forEach((el) => {
    el.textContent = t("continuePlayingBtn");
  });
};

// Форму открыл не гейт, а сценарий истёкшей сессии: снапшота нет, поэтому и
// выигрыша нет — вместо «YOUR WIN: $0.00» показываем, что бонус активирован.
let isExpiredFlow = false;

// Исландская крона без дробной части. Округляем вниз, чтобы не показать больше
// выигранного; меньше 1 kr оставляем с дробью, иначе выигрыш выглядел бы нулём.
const formatWin = (win, currency) =>
  currency === "ISK" && (win >= 1 || win === 0)
    ? String(Math.floor(win))
    : win.toFixed(2);

const renderHeading = (step) => {
  if (!headingTitle || !headingSubtitle) return;

  const snapshot = gameSession.snapshot || {};
  // денежные поля приходят строками
  const win = Number.parseFloat(snapshot.totalWin) || 0;
  const symbol = getCurrencySymbol(snapshot.currency);
  // в сценарии истёкшей сессии считать нечего — берём число из ссылки
  const spins = isExpiredFlow
    ? getFreespinsCount()
    : Number(snapshot.freespinsRemaining) || 0;

  // в заголовке разделитель запятой, в плашке и кнопке — точкой, как в макете
  const winText = formatWin(win, snapshot.currency);
  const amount = `${symbol}${winText.replace(".", ",")}`;
  const dotted = `${symbol}${winText}`;

  renderButtons({ amount: dotted, spins });
  renderReserved({ amount: dotted, spins });

  // экран 1 — выигрыш, экран 2 — подтверждение, последний — фриспины
  const isFirstStep = step === FIRST_STEP;
  const isLastStep = step === LAST_STEP;

  const titleKey =
    isFirstStep && isExpiredFlow
      ? "bonusActivatedTitle"
      : isFirstStep
        ? "winTitle"
        : isLastStep
          ? "claimTitle"
          : "verifyTitle";

  const subtitleKey =
    isFirstStep || isLastStep
      ? "winSubtitle"
      : isExpiredFlow
        ? "verifySubtitleNoAmount"
        : "verifySubtitle";

  headingTitle
    .closest(".two-step-heading")
    ?.classList.toggle("is-compact", !isFirstStep);

  headingTitle.innerHTML = fill(t(titleKey), { amount, spins });

  // «+ N FREE SPINS ARE WAITING» дублировало бы заголовок про активированный бонус
  const showSpinsLine = isFirstStep && !isExpiredFlow;

  if (headingSpins) {
    headingSpins.innerHTML = showSpinsLine
      ? fill(t("winSpins"), { amount, spins })
      : "";
    headingSpins.classList.toggle("hidden", !showSpinsLine);
  }

  headingSubtitle.innerHTML = fill(t(subtitleKey), { amount: dotted, spins });
};

// | CHANGING STEPS
const nextStepBtn = document.querySelectorAll(".next-step-btn");
const headerbackBtn = document.querySelector(".two-step-header-back-btn");
const twoStepFormSteps = document.querySelectorAll(".two-step-form-step");

// шаг 1 (выбор бонуса) выведен из флоу — форма открывается сразу со второго
const FIRST_STEP = 2;
const LAST_STEP = 4;

let initialStep = FIRST_STEP;

// focus: false — для «Назад»: игрок возвращается на уже пройденный шаг, поля
// там заполнены, и автофокус на мобилке зря поднимал клавиатуру
const showStep = (step, { focus = true } = {}) => {
  twoStepFormSteps.forEach((stepWrapper) => {
    stepWrapper.classList.remove("is-active");
    document
      .querySelector(`.two-step-form-step-${step}`)
      .classList.add("is-active");
  });
  const circles = document.querySelectorAll(".two-step-progress-circle");
  circles.forEach((circle, index) => {
    // кружков на один меньше, чем номеров шагов: первый шаг пропущен
    if (index < step - FIRST_STEP + 1) {
      circle.classList.add("active"); // Mark current and previous steps as active
    } else {
      circle.classList.remove("active"); // Remove active class from subsequent steps
    }
  });
  renderHeading(step);

  if (step > FIRST_STEP) {
    headerbackBtn.classList.add("is-visible");
  } else {
    headerbackBtn.classList.remove("is-visible");
  }

  // без rAF намеренно: showStep зовётся из обработчика клика, и на iOS Safari
  // клавиатура поднимается только внутри пользовательского жеста
  if (focus) focusFirstField(step);
};
// showStep(4);

renderHeading(initialStep);

// Курсор ставим в первое НЕзаполненное поле открытого шага, иначе игрок
// сначала целится в инпут и только потом печатает.
// Что пропускаем:
//   readonly — так помечены поля-селекты (страна), у них своё выпадающее меню;
//   radio/checkbox — выбор бонуса и пола, печатать там нечего;
//   .iti__search-input — поиск стран у телефона, в DOM он идёт раньше самого
//   телефона, но полем формы не является;
//   .two-step-promocode-input — промокод здесь можно вводить руками, поэтому он
//   не readonly и часто пуст: на шаге 1 фокус вставал в него, хотя шаг про
//   выбор бонуса. Проверки на пустоту не хватает — гасим его селектором;
//   невидимые (offsetParent === null) — скрытые штат, свёрнутые выпадающие
//   списки;
//   заполненные — по «Назад» и повторным переходам фокус вставал в уже
//   введённые данные и без нужды поднимал клавиатуру. Телефон читается как
//   пустой корректно: при separateDialCode код страны живёт вне value.
// Все поля шага заполнены — не фокусируем ничего.
const focusFirstField = (step) => {
  const stepEl = document.querySelector(`.two-step-form-step-${step}`);

  const field = [
    ...(stepEl?.querySelectorAll(
      "input:not([type='hidden']):not([type='radio']):not([type='checkbox']):not([disabled]):not([readonly]):not(.iti__search-input):not(.two-step-promocode-input)",
    ) || []),
  ].find((el) => el.offsetParent !== null && el.value.trim() === "");

  field?.focus({ preventScroll: true });
};

// снапшот приезжает позже загрузки страницы — перерисовываем на открытии формы
window.addEventListener("c2:gate-opened", (event) => {
  isExpiredFlow = Boolean(event.detail?.expired);

  renderHeading(initialStep);

  // Здесь rAF нужен: форму открывает гейт, overlay только что получил is-open,
  // и до отрисовки фокус не встаёт. Клавиатуру на iOS это всё равно не поднимет
  // — жеста нет, но на десктопе и в Android курсор встанет в поле.
  requestAnimationFrame(() => focusFirstField(initialStep));

  // без выигрыша форму можно закрыть и играть дальше — отсчёт не имеет смысла
  // и дедлайн не сохраняем, иначе он «сгорит» до настоящего открытия.
  // Исключение — истёкшая сессия: там форма неснимаемая, отсчёт нужен.
  const hasWin = Number.parseFloat(gameSession.snapshot?.totalWin) > 0;

  if (!isExpiredFlow && !hasWin) return;

  // В этом сценарии сессии нет, а значит не было и c2:session-started, который
  // обычно сбрасывает дедлайн. Без сброса подтянулся бы протухший из прошлого
  // визита, и таймер открылся бы сразу на 0:00.
  if (isExpiredFlow) {
    try {
      localStorage.removeItem(TIMER_KEY);
    } catch {}
  }

  timerBox?.classList.add("is-visible");
  startTimer();
});
window.addEventListener("lang:changed", () => renderHeading(initialStep));

nextStepBtn.forEach((btn) => {
  if (btn) {
    btn.addEventListener("click", () => {
      initialStep++;
      showStep(initialStep);
    });
  }
});

if (headerbackBtn) {
  headerbackBtn.addEventListener("click", () => {
    initialStep--;
    showStep(initialStep, { focus: false });
  });
}

// | SUBMITTING FORM
const twoStepFormMain = document.querySelector(".two-step-form");

twoStepFormData.lang = localStorage.getItem("preferredLanguage");

// язык мог смениться уже после загрузки — держим поле в актуальном состоянии
window.addEventListener("lang:changed", () => {
  twoStepFormData.lang =
    document.documentElement.getAttribute("lang") ||
    twoStepFormData.lang;
});
let cid = getUrlParameter("cid");
let partner = getUrlParameter("partner");
let offer = getUrlParameter("offer");
// Бонус регистрации выбирается на стороне трафика и приезжает ссылкой. Своего
// значения по умолчанию не подставляем: без параметра бонус назначает бэк, а
// выдуманный id он отобьёт ошибкой «Registration bonus is unavailable».
let bonusId = getUrlParameter("bonusId");

twoStepFormMain.addEventListener("submit", (e) => {
  e.preventDefault();

  const twoStepSubmitBtn = twoStepFormMain.querySelector(".submit-btn");
  const btnLoader = twoStepSubmitBtn.querySelector(
    ".two-step-submit-btn-loader",
  );
  const btnIcon = twoStepSubmitBtn.querySelector(".two-step-submit-btn-icon");
  const btnText = twoStepSubmitBtn.querySelector(".two-step-submit-btn-text");
  btnIcon?.classList.add("hidden");
  btnText.classList.add("hidden");
  btnLoader.classList.remove("hidden");
  twoStepSubmitBtn.disabled = true;

  let {
    street,
    houseNumber,
    apartment,
    birthday,
    bonus,
    city,
    state,
    country,
    currency,
    email,
    firstName,
    gender,
    lastName,
    password,
    phone,
    promocode,
    zipCode,
    lang,
  } = twoStepFormData;

  const type = isPhoneOnlyMode ? "phone" : "email";

  // те же поля, что уходили query-строкой в редиректе; пустые не шлём
  const payload = {
    env: "prod",
    type,
    currency,
    email: isPhoneOnlyMode ? "" : email,
    password,
    phone,
    lang,
    f_name: firstName,
    l_name: lastName,
    birth: birthday,
    gender,
    country,
    state,
    city,
    postal: zipCode,
    street,
    house_number: houseNumber,
    apartment,
    promocode,
    partner,
    offer,
    bonus_id: bonusId,
  };

  const body = Object.fromEntries(
    Object.entries(payload).filter(
      ([, value]) => value !== "" && value != null,
    ),
  );

  const resetSubmitBtn = () => {
    btnText.classList.remove("hidden");
    btnLoader.classList.add("hidden");
    twoStepSubmitBtn.disabled = false;
  };

  if (isRegTest) {
    showRegTestRequest(getRegisterRequest(body));
    return;
  }

  registerPlayer(body)
    .then((data) => {
      markRegistered();
      window.location.href = data.redirectUrl;
    })
    .catch((error) => {
      resetSubmitBtn();
    });
});

// После регистрации уходим в Goldbet. Кнопка «Назад» (браузерная или в шапке
// мобилки) достаёт ленд из bfcache как был — с последним шагом формы и тикающим
// таймером. Помечаем регистрацию в sessionStorage вкладки и при таком возврате
// перезагружаемся: /session по этому cid ответит alreadyRegistered, и игрок
// увидит экран «Вы уже зарегистрированы».
const REGISTERED_KEY = "playable:registered";

function markRegistered() {
  try {
    sessionStorage.setItem(REGISTERED_KEY, "1");
  } catch {
    // приватный режим без storage — останется прежнее поведение
  }
}

window.addEventListener("pageshow", (event) => {
  if (!event.persisted) return;
  let registered = false;
  try {
    registered = sessionStorage.getItem(REGISTERED_KEY) === "1";
  } catch {
    registered = false;
  }
  if (registered) window.location.reload();
});

console.log("Two step form script loaded");

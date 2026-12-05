import { siteConfig } from "./data/site.config.js";

const { salesInfo: initialSalesInfo, siteMeta: initialSiteMeta, cars: initialCars, waHelper } = siteConfig;
const configuredZenixImage = initialCars.find((item) => item.id === "zenix-hybrid")?.image;
const legacyZenixHeroImage = "assets/wwwtoyotaastracoid_product_kijang-innova-zenix-hybrid-ev/sP9vTp7b1TP41L0EVGIWegCvDlRFwTfbQcNtXXEp.jpg";
let salesInfo = initialSalesInfo;
let siteMeta = initialSiteMeta;
let cars = [...initialCars];
let activeCarIndex = 0;
let car = cars[activeCarIndex];
const $ = (selector) => document.querySelector(selector);
const escapeHTML = (value) => String(value ?? "").replace(/[&<>'"]/g, (character) => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  "'": "&#39;",
  '"': "&quot;",
}[character]));
const getUnitName = (unit) => unit.unitName || unit.name;
const setMetaTag = (selector, content, attribute = "name") => {
  const tag = document.head.querySelector(`meta[${attribute}="${selector}"]`) || document.createElement("meta");
  tag.setAttribute(attribute, selector);
  tag.setAttribute("content", content);
  if (!tag.parentNode) document.head.appendChild(tag);
  return tag;
};
const setCanonicalLink = (href) => {
  let link = document.head.querySelector('link[rel="canonical"]');
  if (!link) {
    link = document.createElement("link");
    link.rel = "canonical";
    document.head.appendChild(link);
  }
  link.href = href;
};
const locationInfo = {
  dealer: salesInfo?.dealer || "Toyota Tunas",
  branch: salesInfo?.branch || "Cabang Toyota Bandung",
  address: salesInfo?.address || "Alamat dealer belum tersedia",
  googleMapsUrl: salesInfo?.googleMapsUrl || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${salesInfo?.dealer || "Toyota Tunas"} ${salesInfo?.branch || "Bandung"}`)}`,
};

$("#sales-name").textContent = salesInfo.name;
$("#dealer-name").textContent = salesInfo.branch;
$("#branch-name").textContent = salesInfo.branch;
$("#header-location").href = locationInfo.googleMapsUrl;
$("#header-location").target = "_blank";
$("#footer-dealer").textContent = locationInfo.dealer;
$("#footer-branch").textContent = locationInfo.branch;
$("#footer-address").textContent = locationInfo.address;
$("#maps-cta").href = locationInfo.googleMapsUrl;
$("#maps-cta").target = "_blank";
$("#banner-text").textContent = `Informasi unit dan harga OTR Bandung · Konsultasi langsung dengan ${salesInfo.name}`;
$("#spotlight-title").textContent = car.name;
$("#car-tag").textContent = car.tag;
$("#car-price").textContent = "Memuat OTR...";
$("#car-image").src = car.image;
$("#car-image").alt = car.name;
$("#car-image").classList.toggle("stage__image--vehicle-focus", car.id === "zenix-hybrid");

const canonicalBase = (siteMeta?.baseUrl || window.location.origin || "https://dealertoyotabandung.pages.dev").replace(/\/$/, "");
const canonicalUrl = `${canonicalBase}/`;
const seoTitle = siteMeta.title;
const seoDescription = siteMeta.description;
const seoKeywords = (siteMeta.keywords || []).join(", ");

document.title = seoTitle;
setMetaTag("description", seoDescription, "name");
setMetaTag("robots", "index,follow,max-image-preview:large", "name");
setMetaTag("keywords", seoKeywords, "name");
setMetaTag("og:title", seoTitle, "property");
setMetaTag("og:description", seoDescription, "property");
setMetaTag("og:type", siteMeta.ogType || "website", "property");
setMetaTag("og:site_name", siteMeta.siteName || salesInfo.name, "property");
setMetaTag("og:image", `${canonicalBase}/${siteMeta.image || cars[0].image}`, "property");
setMetaTag("og:locale", siteMeta.locale || "id_ID", "property");
setMetaTag("twitter:card", "summary_large_image", "name");
setMetaTag("twitter:title", seoTitle, "name");
setMetaTag("twitter:description", seoDescription, "name");
setMetaTag("twitter:image", `${canonicalBase}/${siteMeta.image || cars[0].image}`, "name");
setCanonicalLink(canonicalUrl);
const structuredData = {
  "@context": "https://schema.org",
  "@type": "AutoDealer",
  name: locationInfo.branch,
  alternateName: salesInfo.name,
  address: {
    "@type": "PostalAddress",
    streetAddress: salesInfo.address,
    addressLocality: "Bandung",
    addressRegion: "Jawa Barat",
    addressCountry: "ID",
  },
  telephone: `+62${salesInfo.whatsappNumber.replace(/^0/, "")}`,
  url: canonicalBase,
  image: `${canonicalBase}/${siteMeta.image || cars[0].image}`,
  areaServed: {
    "@type": "City",
    name: "Bandung",
  },
};
const scriptTag = document.createElement("script");
scriptTag.type = "application/ld+json";
scriptTag.textContent = JSON.stringify(structuredData, null, 2);
document.head.appendChild(scriptTag);

const generalLink = waHelper.generateLink("general");
const unitLink = waHelper.generateLink("unit", { nameUnit: getUnitName(car) });
$("#header-wa").href = generalLink;
$("#floating-wa").href = generalLink;
$("#footer-wa").href = generalLink;
$("#consult-wa").href = generalLink;
$("#unit-wa").href = unitLink;
document.querySelectorAll("a[target='_blank']").forEach((link) => {
  if (!link.href.includes("wa.me") && !link.href.includes("whatsapp") && !link.href.includes("google.com/maps")) {
    link.removeAttribute("target");
  }
});

function getLowestPrice(unit) {
  const category = pricelist?.categories?.find((item) => item.model.toLowerCase() === (unit.model || "").toLowerCase());
  const numericPrices = getNumericPrices(category);
  if (numericPrices.length === 0) return "Hubungi untuk OTR";
  return `Rp ${Math.min(...numericPrices).toLocaleString("id-ID")}`;
}

function getNumericPrices(category) {
  const values = category?.types?.flatMap((type) => Object.entries(type)
    .filter(([key, value]) => key !== "name" && typeof value === "string" && value !== "-")
    .map(([, value]) => Number(value.replace(/\./g, "")))) || [];
  return values.filter((value) => Number.isFinite(value) && value > 0);
}

function isWithinBudget(modelName, selectedBudget) {
  if (selectedBudget === "all") return true;
  const category = modelCategories.find((item) => item.model === modelName);
  const prices = getNumericPrices(category);
  if (!prices.length) return false;
  const lowest = Math.min(...prices);
  if (selectedBudget === "under-300") return lowest < 300_000_000;
  if (selectedBudget === "300-600") return lowest >= 300_000_000 && lowest <= 600_000_000;
  return lowest > 600_000_000;
}

function renderCarouselDots() {
  $("#carousel-dots").innerHTML = cars.map((item, index) => `<button class="carousel-dot${index === activeCarIndex ? " is-active" : ""}" type="button" aria-label="Tampilkan ${escapeHTML(item.name)}" aria-pressed="${index === activeCarIndex}" data-index="${index}"></button>`).join("");
}

function renderCar(index) {
  activeCarIndex = (index + cars.length) % cars.length;
  car = cars[activeCarIndex];
  $("#spotlight-title").textContent = car.name;
  $("#car-tag").textContent = car.tag;
  $("#fact-powertrain").textContent = (car.tag || "Toyota").split(" /")[0];
  $("#fact-type").textContent = getUnitName(car).split(" ").slice(-2).join(" ");
  $("#fact-source").textContent = pricelist?.updatedAt || "2026";
  $("#car-price").textContent = getLowestPrice(car);
  $("#car-image").src = car.image;
  $("#car-image").alt = car.name;
  $("#car-image").classList.toggle("stage__image--vehicle-focus", car.id === "zenix-hybrid");
  $("#image-fallback strong").textContent = car.name.split(" ").slice(0, 2).join(" ");
  $("#unit-wa").href = waHelper.generateLink("unit", { nameUnit: getUnitName(car) });
  renderCarouselDots();
  $("#carousel-current").textContent = String(activeCarIndex + 1).padStart(2, "0");
}

$("#car-image").addEventListener("error", () => {
  $("#image-fallback").classList.add("is-visible");
});
  $("#car-image").addEventListener("load", () => $("#image-fallback").classList.remove("is-visible"));

const modelTabs = $("#model-tabs");
const modelSelectTrigger = $("#model-select-trigger");
const modelSelectPanel = $("#model-select-panel");
const modelPickerGrid = $("#model-picker-grid");
const modelSelectClose = $("#model-select-close");
const activeModelLabel = $("#active-model-label");
const priceGrid = $("#price-grid");
const tableEmpty = $("#table-empty");
const desktopModelSearch = $("#model-search");
const mobileModelSearch = $("#mobile-model-search");
const desktopSearchEmpty = $("#model-search-empty");
const mobileSearchEmpty = $("#mobile-model-search-empty");
const budgetFilter = $("#budget-filter");
let modelCategories = [];
let activeModel = "";
let previouslyFocusedElement = null;

function updateMobileSelectorLabel(selectedModel) {
  const displayName = selectedModel || "Pilih Model Toyota";
  if (activeModelLabel) activeModelLabel.textContent = displayName;
  if (modelSelectTrigger) {
    const triggerText = selectedModel ? `Pilih Model: ${selectedModel}` : "Pilih Model Toyota";
    modelSelectTrigger.setAttribute("aria-label", triggerText);
  }
}

function setModelSelectionState(selectedModel) {
  document.querySelectorAll(".model-tab").forEach((item) => {
    const active = item.dataset.model === selectedModel;
    item.classList.toggle("is-active", active);
    item.setAttribute("aria-selected", String(active));
    item.tabIndex = active ? 0 : -1;
  });

  if (modelPickerGrid) {
    modelPickerGrid.querySelectorAll(".model-picker-option").forEach((item) => {
      const active = item.dataset.model === selectedModel;
      item.classList.toggle("is-active", active);
      item.setAttribute("aria-pressed", String(active));
    });
  }

  updateMobileSelectorLabel(selectedModel || "");
}

function openMobileModelPicker() {
  if (!modelSelectPanel || !modelSelectTrigger) return;
  previouslyFocusedElement = document.activeElement;
  modelSelectPanel.hidden = false;
  modelSelectTrigger.setAttribute("aria-expanded", "true");
  document.body.classList.add("model-picker-open");
  mobileModelSearch?.focus();
}

function closeMobileModelPicker() {
  if (!modelSelectPanel || !modelSelectTrigger) return;
  modelSelectPanel.hidden = true;
  modelSelectTrigger.setAttribute("aria-expanded", "false");
  document.body.classList.remove("model-picker-open");
  if (previouslyFocusedElement instanceof HTMLElement) previouslyFocusedElement.focus();
}

function formatPrice(value) {
  if (!value || value === "-") return "-";
  return `Rp ${value}`;
}

function getPriceColumns(types) {
  const keys = ["col1", "col2", "nonPremium", "premium", "nonPremiumColor", "premiumColor", "manual", "cvt", "automatic"];
  const labels = {
    col1: "Non-Premium / Manual",
    col2: "Premium / Automatic",
    nonPremium: "Non-Premium",
    premium: "Premium",
    nonPremiumColor: "Non-Premium",
    premiumColor: "Premium",
    manual: "Manual",
    cvt: "CVT / Automatic",
    automatic: "Automatic",
  };
  return keys.filter((key) => types.some((type) => key in type)).map((key) => ({ key, label: labels[key] }));
}

function renderPriceList(categories, activeModel) {
  if (!activeModel) {
    $("#pricelist-meta").textContent = "Pilih model Toyota untuk melihat tipe dan harga OTR Bandung.";
    priceGrid.innerHTML = "";
    tableEmpty.hidden = false;
    tableEmpty.textContent = "Pilih model Toyota untuk melihat daftar tipe dan OTR.";
    return;
  }

  const category = categories.find((item) => item.model === activeModel);
  if (!category) {
    $("#pricelist-meta").textContent = "Model tidak ditemukan pada daftar harga.";
    priceGrid.innerHTML = "";
    tableEmpty.hidden = false;
    tableEmpty.textContent = "Pilih model yang tersedia untuk melihat harga.";
    return;
  }
  const sourceUrl = `./spec.html?model=${encodeURIComponent(category.model)}&type=`;
  const columns = getPriceColumns(category.types);
  $("#pricelist-meta").textContent = `${category.types.length} varian · Harga OTR Bandung · Pembaruan ${escapeHTML(pricelist.updatedAt)}`;
  priceGrid.innerHTML = category.types.map((type, index) => {
    const prices = columns.map((column) => `<span class="price-option"><small>${escapeHTML(column.label)}</small><strong>${escapeHTML(formatPrice(type[column.key]))}</strong></span>`).join("");
    const link = waHelper.generateLink("unit", { nameUnit: type.name });
    const specUrl = `${sourceUrl}${encodeURIComponent(type.name)}`;
    return `<article class="price-card"><div class="price-card__top"><span class="variant-model">${escapeHTML(category.model)}</span><span class="card-number">${String(index + 1).padStart(2, "0")}</span></div><h3>${escapeHTML(type.name)}</h3><div class="price-options">${prices}</div><a class="price-card__cta" href="${escapeHTML(link)}" target="_blank" rel="noopener noreferrer" aria-label="Tanya DP dan cicilan untuk ${escapeHTML(type.name)} melalui WhatsApp"><span aria-hidden="true">↗</span><span>Tanya DP &amp; cicilan via WhatsApp</span></a><a class="price-card__spec" href="${escapeHTML(specUrl)}" aria-label="Lihat spesifikasi ${escapeHTML(type.name)}">Lihat spesifikasi resmi <b aria-hidden="true">↗</b></a></article>`;
  }).join("");
  tableEmpty.hidden = category.types.length > 0;
  tableEmpty.textContent = "Belum ada data harga untuk model ini.";
}

function renderModelOptions(categories) {
  modelCategories = categories;
  modelTabs.innerHTML = categories.map((category, index) => `<button class="model-tab${index === 0 ? " is-active" : ""}" type="button" role="tab" aria-selected="${index === 0}" tabindex="${index === 0 ? "0" : "-1"}" aria-controls="price-grid" data-model="${escapeHTML(category.model)}"><span>${escapeHTML(category.model)}</span><small>Mulai ${escapeHTML(getLowestPrice(category))}</small></button>`).join("");
  if (modelPickerGrid) {
    modelPickerGrid.innerHTML = categories.map((category) => `<button class="model-picker-option" type="button" data-model="${escapeHTML(category.model)}" aria-pressed="false"><span>${escapeHTML(category.model)}</span><small>Mulai ${escapeHTML(getLowestPrice(category))}</small></button>`).join("");
  }
}

function filterModelOptions(query) {
  const normalizedQuery = query.trim().toLocaleLowerCase("id");
  const optionSets = [
    { container: modelTabs, emptyState: desktopSearchEmpty },
    { container: modelPickerGrid, emptyState: mobileSearchEmpty },
  ];
  for (const { container, emptyState } of optionSets) {
    let visibleCount = 0;
    container?.querySelectorAll("[data-model]").forEach((option) => {
      const matches = option.dataset.model.toLocaleLowerCase("id").includes(normalizedQuery)
        && isWithinBudget(option.dataset.model, budgetFilter?.value || "all");
      option.hidden = !matches;
      if (matches) visibleCount += 1;
    });
    if (emptyState) emptyState.hidden = visibleCount > 0;
  }

  const visibleTabs = [...modelTabs.querySelectorAll(".model-tab:not([hidden])")];
  if (!visibleTabs.length) {
    priceGrid.replaceChildren();
    tableEmpty.hidden = true;
    $("#pricelist-meta").textContent = "Tidak ada model yang cocok dengan kriteria ini.";
    return;
  }

  if (!visibleTabs.some((tab) => tab.dataset.model === activeModel)) {
    activeModel = visibleTabs[0].dataset.model;
  }
  setModelSelectionState(activeModel);
  renderPriceList(modelCategories, activeModel);
}

function selectModel(modelName) {
  activeModel = modelName;
  setModelSelectionState(activeModel);
  renderPriceList(modelCategories, activeModel);
  closeMobileModelPicker();
}

let pricelist;
Promise.all([
  fetch("./data/pricelist.json").then((response) => {
    if (!response.ok) throw new Error(`Pricelist request failed: ${response.status}`);
    return response.json();
  }),
  fetch("/api/catalog?resource=all", { headers: { accept: "application/json" } })
    .then((response) => response.ok ? response.json() : null)
    .catch(() => null),
])
  .then(([fallbackData, dynamicData]) => {
    if (dynamicData?.vehicles?.length) {
      cars = dynamicData.vehicles.map((item) => ({
        ...item,
        image: item.id === "zenix-hybrid" && item.image === legacyZenixHeroImage
          ? configuredZenixImage || item.image
          : item.image,
        hotspots: Array.isArray(item.hotspots) ? item.hotspots : [],
      }));
      car = cars[0] || car;
      $("#spotlight-title").textContent = car.name;
      $("#car-tag").textContent = car.tag;
      $("#car-image").src = car.image;
      $("#car-image").alt = car.name;
      $("#unit-wa").href = waHelper.generateLink("unit", { nameUnit: getUnitName(car) });
    }
    const data = dynamicData?.pricelist?.categories?.length
      ? { ...fallbackData, dealer: dynamicData.pricelist.dealer, updatedAt: dynamicData.pricelist.updatedAt || fallbackData.updatedAt, categories: dynamicData.pricelist.categories }
      : fallbackData;
    renderPromotions(dynamicData?.promotions || []);
    pricelist = data;
    $("#car-price").textContent = getLowestPrice(car);
    $("#unit-wa").href = waHelper.generateLink("unit", { nameUnit: getUnitName(car) });
    $("#carousel-total").textContent = `dari ${cars.length} unit`;
    renderCar(activeCarIndex);
    renderModelOptions(data.categories);

    modelTabs.addEventListener("click", (event) => {
      const tab = event.target.closest(".model-tab");
      if (!tab) return;
      selectModel(tab.dataset.model);
    });
    modelTabs.addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      const tabs = [...modelTabs.querySelectorAll(".model-tab:not([hidden])")];
      const activeIndex = tabs.indexOf(document.activeElement);
      if (activeIndex < 0 || !tabs.length) return;
      event.preventDefault();
      const nextIndex = event.key === "Home" ? 0
        : event.key === "End" ? tabs.length - 1
          : (activeIndex + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
      tabs[nextIndex].focus();
      selectModel(tabs[nextIndex].dataset.model);
    });

    if (modelPickerGrid) {
      modelPickerGrid.addEventListener("click", (event) => {
        const button = event.target.closest(".model-picker-option");
        if (!button) return;
        selectModel(button.dataset.model);
      });
    }

    if (modelSelectTrigger) {
      modelSelectTrigger.addEventListener("click", () => {
        const isHidden = modelSelectPanel && modelSelectPanel.hidden === false;
        if (isHidden) {
          closeMobileModelPicker();
        } else {
          openMobileModelPicker();
        }
      });
    }

    if (modelSelectClose) {
      modelSelectClose.addEventListener("click", closeMobileModelPicker);
    }

    if (modelSelectPanel) {
      modelSelectPanel.addEventListener("click", (event) => {
        if (event.target === modelSelectPanel) closeMobileModelPicker();
      });
    }

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && modelSelectPanel && modelSelectPanel.hidden === false) {
        event.preventDefault();
        closeMobileModelPicker();
      }
      if (event.key !== "Tab" || !modelSelectPanel || modelSelectPanel.hidden) return;
      const focusable = [...modelSelectPanel.querySelectorAll("button:not([hidden]), input:not([hidden])")];
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });

    desktopModelSearch?.addEventListener("input", () => {
      filterModelOptions(desktopModelSearch.value);
    });
    mobileModelSearch?.addEventListener("input", () => {
      filterModelOptions(mobileModelSearch.value);
    });
    budgetFilter?.addEventListener("change", () => {
      filterModelOptions(desktopModelSearch?.value || mobileModelSearch?.value || "");
    });
    const featuredModel = car?.model || "";
    const initialModel = data.categories.find((category) =>
      category.model.toLocaleLowerCase("id") === featuredModel.toLocaleLowerCase("id")
    )?.model || data.categories[0]?.model;
    if (initialModel) selectModel(initialModel);
  })
  .catch((error) => {
    console.error("Pricelist could not be loaded.", error);
    $("#pricelist-meta").textContent = "Data pricelist belum dapat dimuat.";
    tableEmpty.hidden = false;
    tableEmpty.textContent = "Data harga tidak dapat dimuat saat ini. Silakan coba lagi nanti.";
  });

function renderPromotions(promotions) {
  const section = $("#promotions");
  const list = $("#promotion-list");
  if (!section || !list || !Array.isArray(promotions) || promotions.length === 0) return;

  const elements = promotions.map((promotion) => {
    const article = document.createElement("article");
    article.className = "promotion-card";
    if (promotion.image) {
      let imageUrl;
      try {
        imageUrl = new URL(promotion.image, window.location.origin);
      } catch {
        imageUrl = null;
      }
      if (imageUrl?.origin === window.location.origin && /\.(?:jpe?g|png|webp)$/i.test(imageUrl.pathname)) {
        const image = document.createElement("img");
        image.src = imageUrl.href;
        image.alt = "";
        image.loading = "lazy";
        image.decoding = "async";
        article.append(image);
        article.classList.add("promotion-card--with-image");
      }
    }

    const content = document.createElement("div");
    content.className = "promotion-card__content";
    const title = document.createElement("h3");
    title.textContent = promotion.title;
    const description = document.createElement("p");
    description.textContent = promotion.description;
    const period = document.createElement("p");
    period.className = "promotion-card__period";
    const periodStart = promotion.startsAt ? new Date(promotion.startsAt) : null;
    const periodEnd = promotion.endsAt ? new Date(promotion.endsAt) : null;
    const formatter = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric" });
    period.textContent = periodStart && periodEnd && !Number.isNaN(periodStart.valueOf()) && !Number.isNaN(periodEnd.valueOf())
      ? `${formatter.format(periodStart)} – ${formatter.format(periodEnd)}`
      : "Periode dan syarat dikonfirmasi dengan sales.";
    const action = document.createElement("a");
    action.className = "button button--primary";
    action.href = waHelper.generateLink("promo", { namePromo: promotion.title });
    action.target = "_blank";
    action.rel = "noopener noreferrer";
    action.textContent = "Tanya penawaran";
    content.append(title, description, period, action);
    article.append(content);
    return article;
  });
  list.replaceChildren(...elements);
  section.hidden = false;
}

$("#carousel-prev").addEventListener("click", () => renderCar(activeCarIndex - 1));
$("#carousel-next").addEventListener("click", () => renderCar(activeCarIndex + 1));
$("#carousel-dots").addEventListener("click", (event) => {
  const dot = event.target.closest(".carousel-dot");
  if (dot) renderCar(Number(dot.dataset.index));
});

let touchStartX = 0;
$("#car-stage").addEventListener("touchstart", (event) => { touchStartX = event.changedTouches[0].clientX; }, { passive: true });
$("#car-stage").addEventListener("touchend", (event) => {
  const deltaX = event.changedTouches[0].clientX - touchStartX;
  if (Math.abs(deltaX) > 45) renderCar(activeCarIndex + (deltaX < 0 ? 1 : -1));
}, { passive: true });
$("#car-stage").addEventListener("keydown", (event) => {
  if (event.target !== $("#car-stage")) return;
  if (event.key === "ArrowLeft") {
    event.preventDefault();
    renderCar(activeCarIndex - 1);
  }
  if (event.key === "ArrowRight") {
    event.preventDefault();
    renderCar(activeCarIndex + 1);
  }
});

renderCarouselDots();

$("#mobile-wa").href = generalLink;

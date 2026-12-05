import { siteConfig } from "./data/site.config.js";

const params = new URLSearchParams(window.location.search);
const requestedModel = params.get("model") || "";
const requestedType = params.get("type") || "";
const normalize = (value) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const escapeHTML = (value) => String(value ?? "").replace(/[&<>'"]/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;",
}[character]));
const prettyLabel = (value) => value.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/Mm$/, " (mm)").replace(/Cc$/, " (cc)").replace(/Ps$/, " (PS)").replace(/L$/, " (L)").replace(/^./, (character) => character.toUpperCase());
const specTitle = document.querySelector("#spec-title");
const specType = document.querySelector("#spec-type");
const specIntro = document.querySelector("#spec-intro");
const specStatus = document.querySelector("#spec-status");
const sections = document.querySelector("#spec-sections");
const sourceLink = document.querySelector("#spec-source-link");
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

function findProduct(products) {
  const model = normalize(requestedModel);
  const aliases = {
    "innova zenix": "innova zenix hybrid ev",
    "veloz hybrid": "veloz hybrid ev",
    "all new voxy": "voxy",
    voxy: "voxy",
    calya: "calya",
  };
  const target = aliases[model] || model;
  return products.find((product) => normalize(product.model) === target)
    || products.find((product) => normalize(product.model).includes(target) || target.includes(normalize(product.model)));
}

function findCar() {
  return siteConfig.cars.find((car) => normalize(car.model) === normalize(requestedModel))
    || siteConfig.cars.find((car) => normalize(car.name).includes(normalize(requestedModel)));
}

function renderValue(value) {
  if (value === null || value === undefined || value === "") return "-";
  if (typeof value !== "object") return String(value);
  return Object.entries(value).map(([key, nestedValue]) => `<span><b>${escapeHTML(prettyLabel(key))}</b>${escapeHTML(renderValue(nestedValue))}</span>`).join("");
}

function renderSpecifications(product) {
  sections.innerHTML = Object.entries(product.specifications || {}).map(([sectionName, values]) => `<article class="spec-section"><h3>${escapeHTML(prettyLabel(sectionName))}</h3><div class="spec-table">${Object.entries(values).map(([key, value]) => `<div class="spec-row"><span>${escapeHTML(prettyLabel(key))}</span><strong>${escapeHTML(renderValue(value))}</strong></div>`).join("")}</div></article>`).join("");
}

fetch("./data/official-specifications.json")
  .then((response) => {
    if (!response.ok) throw new Error("Data spesifikasi tidak tersedia");
    return response.json();
  })
  .then((data) => {
    const product = findProduct(data.products);
    const car = findCar();
    const officialPage = data.officialCatalogPages.find((page) => normalize(page.model).includes(normalize(requestedModel)) || normalize(requestedModel).includes(normalize(page.model)));
    const sourceUrl = product?.sourceUrl || officialPage?.url;
    specTitle.textContent = car?.name || requestedModel || "Toyota";
    specType.textContent = requestedType || car?.unitName || "Spesifikasi teknis resmi";
    const pageTitle = `Spesifikasi ${specTitle.textContent} | Tama Tunas Toyota`;
    const pageDescription = product
      ? `Lihat ringkasan spesifikasi resmi ${specTitle.textContent}${requestedType ? ` ${requestedType}` : ""} dari Tama Tunas Toyota Kiaracondong.`
      : `Informasi spesifikasi ${specTitle.textContent} belum tersedia pada dataset lokal. Buka sumber resmi Toyota untuk detail terbaru.`;
    document.title = pageTitle;
    setMetaTag("description", pageDescription);
    setMetaTag("og:title", pageTitle, "property");
    setMetaTag("og:description", pageDescription, "property");
    setMetaTag("twitter:title", pageTitle);
    setMetaTag("twitter:description", pageDescription);
    if (product) {
      specIntro.textContent = "Ringkasan teknis unit yang dirangkum dari sumber resmi Toyota Astra Motor.";
      specStatus.textContent = `Tipe terverifikasi: ${product.availableTypes.length} · Diambil ${data.capturedAt}`;
      const canonical = new URL("./spec.html", window.location.href);
      canonical.searchParams.set("model", car?.model || requestedModel);
      if (requestedType) canonical.searchParams.set("type", requestedType);
      setCanonicalLink(canonical.href);
      setMetaTag("robots", "index,follow");
      renderSpecifications(product);
    } else {
      specIntro.textContent = "Halaman spesifikasi pribadi Tama Tunas Toyota. Detail teknis resmi untuk model ini belum tersedia di dataset terverifikasi kami.";
      specStatus.textContent = "Data teknis belum tersedia di dataset lokal";
      setCanonicalLink(new URL("./spec.html", window.location.href).href);
      setMetaTag("robots", "noindex,follow");
      sections.innerHTML = `<article class="spec-empty"><strong>Spesifikasi sedang diperbarui</strong><p>Silakan buka sumber resmi Toyota untuk detail terbaru model ini.</p></article>`;
    }
    if (sourceUrl) {
      sourceLink.href = sourceUrl;
    } else {
      sourceLink.hidden = true;
    }
  })
  .catch((error) => {
    console.error("Official specification data could not be loaded.", error);
    specTitle.textContent = requestedModel || "Spesifikasi Toyota";
    specIntro.textContent = "Data spesifikasi belum dapat dimuat. Silakan kembali ke showroom dan coba lagi.";
    specStatus.textContent = "Data tidak tersedia";
    setMetaTag("robots", "noindex,follow");
  });

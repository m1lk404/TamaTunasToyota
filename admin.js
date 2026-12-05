const statusMessage = document.querySelector("#admin-status");
const reviewList = document.querySelector("#admin-review-list");
const statusFilter = document.querySelector("#review-status-filter");
const totalsMessage = document.querySelector("#admin-totals");
let isLoading = false;

async function bindCatalogSummary() {
  const status = document.querySelector("#catalog-admin-status");
  try {
    const [reviewsResponse, vehicleResponse, promotionResponse] = await Promise.all([
      fetch("/api/admin/reviews?status=all&limit=1", { headers: { accept: "application/json" }, credentials: "same-origin" }),
      fetch("/api/admin/catalog/vehicles", { headers: { accept: "application/json" }, credentials: "same-origin" }),
      fetch("/api/admin/catalog/promotions", { headers: { accept: "application/json" }, credentials: "same-origin" }),
    ]);
    const reviews = await readJsonResponse(reviewsResponse);
    const vehicles = await readJsonResponse(vehicleResponse);
    const promotions = await readJsonResponse(promotionResponse);
    document.querySelector("#summary-reviews").textContent = Object.values(reviews.totals).reduce((sum, count) => sum + Number(count || 0), 0);
    document.querySelector("#summary-pending").textContent = reviews.totals.pending || 0;
    document.querySelector("#summary-vehicles").textContent = vehicles.rows.length;
    document.querySelector("#summary-promotions").textContent = promotions.rows.filter((row) => row.active).length;
    status.textContent = "Ringkasan konten dan konfigurasi D1 dimuat.";
  } catch (error) {
    status.textContent = error.message;
  }
}

function submitCatalogForm(form, resource) {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const status = document.querySelector("#catalog-admin-status");
    const submit = form.querySelector("[type='submit']");
    submit.disabled = true;
    try {
      const data = Object.fromEntries(new FormData(form).entries());
      if (resource === "pricelist") data.types = JSON.parse(data.types);
      if (resource === "settings") data.value = JSON.parse(data.value);
      if (resource === "promotions") {
        data.startsAt = data.startsAt ? new Date(data.startsAt).toISOString() : "";
        data.endsAt = data.endsAt ? new Date(data.endsAt).toISOString() : "";
      }
      const response = await fetch(`/api/admin/catalog/${resource}`, {
        method: "POST",
        headers: { accept: "application/json", "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(data),
      });
      const result = await readJsonResponse(response);
      status.textContent = `${resource === "settings" ? "Pengaturan" : "Konten"} berhasil disimpan.`;
      form.reset();
      await bindCatalogSummary();
    } catch (error) {
      status.textContent = error.message;
      status.classList.add("is-error");
    } finally {
      submit.disabled = false;
    }
  });
}

function setStatus(message, isError = false) {
  statusMessage.textContent = message;
  statusMessage.classList.toggle("is-error", isError);
}

async function readJsonResponse(response) {
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error("Respons server tidak dapat dibaca.");
  }
  if (!response.ok) throw new Error(payload?.error?.message || "Permintaan admin gagal.");
  return payload;
}

function makeButton(label, action, id, disabled = false) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.dataset.action = action;
  button.dataset.id = id;
  button.disabled = disabled;
  return button;
}

function renderPhoto(photo, reviewId) {
  const wrapper = document.createElement("div");
  wrapper.className = "admin-review__photo";
  if (photo.status === "stored") {
    const image = document.createElement("img");
    image.src = photo.url;
    image.alt = photo.kind === "customer" ? "Foto pelanggan yang dikirim untuk moderasi" : "Foto kendaraan yang dikirim untuk moderasi";
    image.loading = "lazy";
    image.decoding = "async";
    image.addEventListener("error", () => {
      image.replaceWith(document.createTextNode("Foto tidak dapat dimuat."));
    }, { once: true });
    wrapper.append(image);
  } else {
    const note = document.createElement("p");
    note.textContent = photo.status === "uploading"
      ? "Unggahan foto masih diproses."
      : `Foto ${photo.kind === "customer" ? "pelanggan" : "kendaraan"} menunggu unggahan (${Math.ceil(photo.byteSize / 1024)} KB).`;
    wrapper.append(note);
    if (photo.status === "uploading" && photo.recoveryAvailable) {
      wrapper.append(makeButton("Pulihkan unggahan", "recover-photo", `${reviewId}:${photo.kind}`));
    }
  }
  wrapper.append(makeButton(`Hapus foto ${photo.kind === "customer" ? "pelanggan" : "kendaraan"}`, "remove-photo", `${reviewId}:${photo.kind}`));
  return wrapper;
}

function renderReview(review) {
  const article = document.createElement("article");
  article.className = "admin-review";
  const body = document.createElement("div");
  const header = document.createElement("div");
  header.className = "admin-review__header";
  const name = document.createElement("strong");
  name.textContent = review.customerName;
  const status = document.createElement("span");
  status.className = "admin-review__badge";
  status.textContent = review.status;
  header.append(name, status);
  if (review.featured) {
    const featured = document.createElement("span");
    featured.className = "admin-review__badge";
    featured.textContent = "Unggulan";
    header.append(featured);
  }
  const rating = document.createElement("p");
  rating.className = "admin-review__rating";
  rating.setAttribute("aria-label", `Rating ${review.rating} dari 5`);
  rating.textContent = `${"★".repeat(review.rating)}${"☆".repeat(5 - review.rating)}`;
  const testimonial = document.createElement("p");
  testimonial.className = "admin-review__text";
  testimonial.textContent = review.testimonial;
  const vehicle = document.createElement("p");
  vehicle.className = "admin-review__vehicle";
  vehicle.textContent = `Kendaraan: ${review.vehicle}`;
  const date = document.createElement("p");
  date.className = "admin-review__date";
  date.textContent = `Dikirim ${new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" }).format(new Date(review.createdAt))}`;
  const actions = document.createElement("div");
  actions.className = "admin-review__actions";
  if (review.status !== "approved") actions.append(makeButton("Setujui", "approve", review.id));
  if (review.status !== "rejected") actions.append(makeButton("Tolak", "reject", review.id));
  if (review.status === "approved") actions.append(makeButton(review.featured ? "Hapus unggulan" : "Jadikan unggulan", "feature", review.id));
  actions.append(makeButton("Hapus ulasan", "delete", review.id));
  body.append(header, rating, testimonial, vehicle, date, actions);

  const photos = document.createElement("div");
  photos.className = "admin-review__photos";
  for (const photo of review.photos) photos.append(renderPhoto(photo, review.id));
  article.append(body, photos);
  return article;
}

async function loadReviews() {
  if (isLoading) return;
  isLoading = true;
  reviewList.replaceChildren();
  setStatus("Memuat antrean ulasan...");
  try {
    const response = await fetch(`/api/admin/reviews?status=${encodeURIComponent(statusFilter.value)}&limit=50`, {
      headers: { accept: "application/json" },
      credentials: "same-origin",
    });
    const result = await readJsonResponse(response);
    totalsMessage.textContent = `Menunggu ${result.totals.pending || 0} · Disetujui ${result.totals.approved || 0} · Ditolak ${result.totals.rejected || 0} · Masuk sebagai ${result.actor}`;
    if (!result.reviews.length) {
      const empty = document.createElement("p");
      empty.className = "admin-empty";
      empty.textContent = "Tidak ada ulasan pada filter ini.";
      reviewList.append(empty);
    } else {
      for (const review of result.reviews) reviewList.append(renderReview(review));
    }
    setStatus(`${result.reviews.length} ulasan dimuat.`);
  } catch (error) {
    console.error("Admin review queue could not be loaded.", error);
    setStatus(error.message, true);
  } finally {
    isLoading = false;
  }
}

async function sendAction(button, method, url, body) {
  button.disabled = true;
  try {
    const response = await fetch(url, {
      method,
      headers: { accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      credentials: "same-origin",
    });
    await readJsonResponse(response);
    await bindCatalogSummary();
    await loadReviews();
  } catch (error) {
    console.error("Admin review action failed.", error);
    setStatus(error.message, true);
  } finally {
    button.disabled = false;
  }
}

statusFilter.addEventListener("change", loadReviews);
reviewList.addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const [reviewId, photoKind] = button.dataset.id.split(":");
  const action = button.dataset.action;
  if (action === "delete" && !window.confirm("Hapus ulasan dan seluruh foto terkait secara permanen?")) return;
  if (action === "remove-photo" && !window.confirm("Hapus foto ini dari ulasan?")) return;
  if (action === "recover-photo" && !window.confirm("Periksa objek R2 dan pulihkan status unggahan yang macet?")) return;

  if (action === "recover-photo") {
    await sendAction(button, "POST", `/api/admin/reviews/${encodeURIComponent(reviewId)}/photos/${encodeURIComponent(photoKind)}/recover`);
    return;
  }
  if (action === "remove-photo") {
    await sendAction(button, "DELETE", `/api/admin/reviews/${encodeURIComponent(reviewId)}/photos/${encodeURIComponent(photoKind)}`);
    return;
  }
  if (action === "delete") {
    await sendAction(button, "DELETE", `/api/admin/reviews/${encodeURIComponent(reviewId)}`);
    return;
  }
  if (action === "approve" || action === "reject") {
    await sendAction(button, "PATCH", `/api/admin/reviews/${encodeURIComponent(reviewId)}`, { status: action === "approve" ? "approved" : "rejected" });
    return;
  }
  if (action === "feature") {
    const isFeatured = button.textContent === "Hapus unggulan";
    await sendAction(button, "PATCH", `/api/admin/reviews/${encodeURIComponent(reviewId)}`, { featured: !isFeatured });
  }
});

submitCatalogForm(document.querySelector("#vehicle-editor"), "vehicles");
submitCatalogForm(document.querySelector("#pricelist-editor"), "pricelist");
submitCatalogForm(document.querySelector("#promotion-editor"), "promotions");
submitCatalogForm(document.querySelector("#settings-editor"), "settings");

await bindCatalogSummary();
await loadReviews();

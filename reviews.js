const reviewStatus = document.querySelector("#review-status");
const reviewList = document.querySelector("#review-list");
const reviewFormPanel = document.querySelector("#review-form-panel");
const reviewForm = document.querySelector("#review-form");
const reviewFormStatus = document.querySelector("#review-form-status");
const reviewAvailability = document.querySelector("#review-availability");
const reviewSubmit = document.querySelector("#review-submit");
const reviewSubmitLabel = reviewSubmit.firstChild;
const reviewFormActions = reviewSubmit.parentElement;
const turnstileSlot = document.querySelector("#turnstile-slot");
const formInputs = {
  customerName: reviewForm.elements.customerName,
  vehicle: reviewForm.elements.vehicle,
  rating: reviewForm.elements.rating,
  testimonial: reviewForm.elements.testimonial,
  customerPhoto: reviewForm.elements.customerPhoto,
  vehiclePhoto: reviewForm.elements.vehiclePhoto,
  consent: reviewForm.elements.consent,
  website: reviewForm.elements.website,
};
let turnstileWidget;
let turnstileLoading;
let turnstileToken = "";
let submissionEnabled = false;
let submissionConfigured = false;
let turnstileSiteKey = "";
let pendingPhotoUploads;
let submissionKey;
let turnstileRetryButton;

const submissionKeyStorage = "tama-review-submission-key";
const turnstileScriptTimeoutMs = 30_000;
const turnstileAvailableMessage = "Formulir ulasan dapat digunakan. Verifikasi keamanan akan dimuat saat formulir dibuka.";

function setFormStatus(message, isError = false) {
  reviewFormStatus.textContent = message;
  reviewFormStatus.classList.toggle("is-error", isError);
}

function setReviewStatus(message, isError = false) {
  reviewStatus.textContent = message;
  reviewStatus.classList.toggle("is-error", isError);
}

async function readJsonResponse(response) {
  let payload;
  try {
    payload = JSON.parse(await response.text());
  } catch {
    throw new Error("Respons layanan tidak dapat dibaca.");
  }
  if (!response.ok) throw new Error(payload?.error?.message || "Permintaan tidak dapat diproses.");
  return payload;
}

function setSubmissionEnabled(enabled, reason = "") {
  submissionEnabled = enabled;
  reviewSubmit.disabled = !enabled;
  if (reason) setFormStatus(reason, !enabled);
  else if (enabled) setFormStatus("");
}

function setSubmissionConfigured(enabled, message) {
  submissionConfigured = enabled;
  reviewFormPanel.dataset.enabled = String(enabled);
  reviewFormPanel.querySelector("summary").setAttribute("aria-disabled", String(!enabled));
  setTurnstileAvailability(message, !enabled);
}

function setTurnstileAvailability(message, isError = false) {
  reviewAvailability.textContent = message;
  reviewAvailability.classList.toggle("is-error", isError);
}

function getSubmissionKey() {
  if (submissionKey) return submissionKey;
  try {
    const stored = sessionStorage.getItem(submissionKeyStorage);
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(stored || "")) {
      submissionKey = stored;
      return submissionKey;
    }
    sessionStorage.removeItem(submissionKeyStorage);
  } catch {
    submissionKey = undefined;
  }
  submissionKey = crypto.randomUUID();
  try {
    sessionStorage.setItem(submissionKeyStorage, submissionKey);
  } catch {
    return submissionKey;
  }
  return submissionKey;
}

function clearSubmissionKey() {
  submissionKey = undefined;
  try {
    sessionStorage.removeItem(submissionKeyStorage);
  } catch {
    submissionKey = undefined;
  }
}

function removeTurnstileRetryButton() {
  turnstileRetryButton?.remove();
  turnstileRetryButton = undefined;
}

function showTurnstileRetryButton() {
  if (turnstileRetryButton?.isConnected) return;
  turnstileRetryButton = document.createElement("button");
  turnstileRetryButton.id = "review-turnstile-retry";
  turnstileRetryButton.className = "button button--light";
  turnstileRetryButton.type = "button";
  turnstileRetryButton.textContent = "Coba verifikasi lagi";
  turnstileRetryButton.addEventListener("click", async () => {
    removeTurnstileRetryButton();
    turnstileToken = "";
    setSubmissionEnabled(false, "Memulai ulang verifikasi keamanan...");

    if (turnstileWidget !== undefined && window.turnstile) {
      try {
        window.turnstile.reset(turnstileWidget);
        setFormStatus("Selesaikan verifikasi keamanan sebelum mengirim.");
        return;
      } catch {
        console.error("Turnstile widget reset failed; recreating it.");
        try {
          window.turnstile.remove(turnstileWidget);
        } catch {
          console.error("Turnstile widget removal failed; recreating it.");
        }
      }
    }

    turnstileWidget = undefined;
    turnstileSlot.replaceChildren();
    try {
      await loadTurnstile(turnstileSiteKey);
      setTurnstileAvailability(turnstileAvailableMessage);
      setFormStatus("Selesaikan verifikasi keamanan sebelum mengirim.");
    } catch {
      handleTurnstileLoadFailure();
    }
  });
  reviewFormActions.append(turnstileRetryButton);
}

function handleTurnstileLoadFailure() {
  turnstileToken = "";
  turnstileWidget = undefined;
  turnstileSlot.replaceChildren();
  const message = "Verifikasi keamanan gagal dimuat atau dimulai. Periksa koneksi lalu coba lagi.";
  setSubmissionEnabled(false, message);
  setTurnstileAvailability(message, true);
  showTurnstileRetryButton();
  console.error("Turnstile could not be loaded or rendered.");
}

async function uploadPendingPhotos() {
  const remaining = [];
  for (const upload of pendingPhotoUploads.uploads) {
    const selected = pendingPhotoUploads.photos.find((item) => item.kind === upload.kind);
    if (!selected) {
      remaining.push(upload);
      continue;
    }
    try {
      const uploadResponse = await fetch(`/api/reviews/${encodeURIComponent(pendingPhotoUploads.reviewId)}/photos/${encodeURIComponent(upload.kind)}`, {
        method: "PUT",
        headers: {
          authorization: `Bearer ${upload.token}`,
          "content-type": selected.file.type,
        },
        body: selected.file,
      });
      await readJsonResponse(uploadResponse);
    } catch (error) {
      console.error(`The ${upload.kind} photo could not be uploaded.`, error);
      remaining.push(upload);
    }
  }
  pendingPhotoUploads.uploads = remaining;
  if (remaining.length) {
    reviewSubmit.disabled = false;
    setFormStatus("Ulasan sudah diterima dan tidak akan dikirim ulang. Foto masih tersimpan pada formulir; pilih Coba unggah foto lagi untuk mencoba kembali.", true);
    return false;
  }

  reviewForm.reset();
  pendingPhotoUploads = undefined;
  clearSubmissionKey();
  reviewSubmitLabel.textContent = "Kirim untuk ditinjau ";
  turnstileToken = "";
  if (turnstileWidget !== undefined) window.turnstile.reset(turnstileWidget);
  setFormStatus("Ulasan terkirim dan menunggu moderasi. Ulasan tidak akan tampil sebelum disetujui.");
  await loadApprovedReviews();
  return true;
}

function loadTurnstile(siteKey) {
  if (turnstileWidget !== undefined) return Promise.resolve();
  if (turnstileLoading) return turnstileLoading;
  turnstileLoading = (window.turnstile ? Promise.resolve() : new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.dataset.reviewTurnstile = "true";
    script.async = true;
    script.defer = true;
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      script.onload = null;
      script.onerror = null;
      if (error) {
        script.remove();
        reject(error);
      } else {
        resolve();
      }
    };
    const timeoutId = window.setTimeout(
      () => finish(new Error("Verifikasi keamanan terlalu lama dimuat.")),
      turnstileScriptTimeoutMs,
    );
    script.onload = () => finish();
    script.onerror = () => finish(new Error("Verifikasi keamanan tidak dapat dimuat."));
    document.head.append(script);
  })).then(() => {
  if (!window.turnstile) {
    document.querySelector('script[data-review-turnstile="true"]')?.remove();
    throw new Error("Verifikasi keamanan tidak dapat dimuat.");
  }
    turnstileWidget = window.turnstile.render(turnstileSlot, {
      sitekey: siteKey,
      action: "review_submission",
      callback: (token) => {
        turnstileToken = token;
      removeTurnstileRetryButton();
      setTurnstileAvailability(turnstileAvailableMessage);
        setSubmissionEnabled(true);
      },
      "expired-callback": () => {
        turnstileToken = "";
      const message = "Verifikasi kedaluwarsa. Selesaikan ulang sebelum mengirim.";
      setSubmissionEnabled(false, message);
      setTurnstileAvailability(message, true);
      showTurnstileRetryButton();
      },
      "error-callback": () => {
        turnstileToken = "";
      const message = "Verifikasi keamanan mengalami gangguan. Coba mulai ulang verifikasi.";
      setSubmissionEnabled(false, message);
      setTurnstileAvailability(message, true);
      showTurnstileRetryButton();
      },
      "timeout-callback": () => {
        turnstileToken = "";
      const message = "Verifikasi keamanan memerlukan waktu terlalu lama. Coba mulai ulang verifikasi.";
      setSubmissionEnabled(false, message);
      setTurnstileAvailability(message, true);
      showTurnstileRetryButton();
      },
    });
  }).finally(() => {
    turnstileLoading = undefined;
  });
  return turnstileLoading;
}

function makePhotoGallery(photos, customerName) {
  if (!photos?.length) return null;
  const gallery = document.createElement("div");
  gallery.className = `review-card__photos${photos.length === 1 ? " review-card__photos--single" : ""}`;
  for (const photo of photos) {
    const image = document.createElement("img");
    image.src = photo.url;
    image.alt = photo.kind === "customer" ? `Foto pelanggan ${customerName}` : `Foto kendaraan ${customerName}`;
    image.loading = "lazy";
    image.decoding = "async";
    image.addEventListener("error", () => image.remove(), { once: true });
    gallery.append(image);
  }
  return gallery;
}

function renderReviews(reviews) {
  reviewList.replaceChildren();
  if (!reviews.length) {
    const empty = document.createElement("article");
    empty.className = "review-empty";
    const mark = document.createElement("span");
    mark.className = "review-empty__mark";
    mark.setAttribute("aria-hidden", "true");
    mark.textContent = "“";
    const copy = document.createElement("div");
    const title = document.createElement("h3");
    title.textContent = "Belum ada ulasan yang dipublikasikan.";
    const description = document.createElement("p");
    description.textContent = "Ulasan pelanggan akan muncul di sini setelah dikirim dan disetujui. Kami tidak menampilkan ulasan contoh.";
    copy.append(title, description);
    empty.append(mark, copy);
    reviewList.append(empty);
    return;
  }

  for (const review of reviews) {
    const card = document.createElement("article");
    card.className = "review-card";
    if (review.featured) card.classList.add("review-card--featured");
    const gallery = makePhotoGallery(review.photos, review.customerName);
    if (gallery) card.append(gallery);
    const body = document.createElement("div");
    body.className = "review-card__body";
    const rating = document.createElement("p");
    rating.className = "review-card__rating";
    rating.setAttribute("aria-label", `Rating ${review.rating} dari 5`);
    rating.textContent = `${"★".repeat(review.rating)}${"☆".repeat(5 - review.rating)}`;
    const quote = document.createElement("p");
    quote.className = "review-card__quote";
    quote.textContent = `“${review.testimonial}”`;
    const name = document.createElement("p");
    name.className = "review-card__name";
    name.textContent = review.customerName;
    const vehicle = document.createElement("p");
    vehicle.className = "review-card__vehicle";
    vehicle.textContent = review.vehicle;
    const date = document.createElement("p");
    date.className = "review-card__date";
    const parsedDate = new Date(review.createdAt);
    date.textContent = Number.isNaN(parsedDate.valueOf())
      ? ""
      : new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "long", year: "numeric" }).format(parsedDate);
    body.append(rating, quote, name, vehicle, date);
    card.append(body);
    reviewList.append(card);
  }
}

async function loadApprovedReviews() {
  try {
    const response = await fetch("/api/reviews?limit=12", { headers: { accept: "application/json" } });
    const result = await readJsonResponse(response);
    renderReviews(result.reviews);
    setReviewStatus(`${result.total} ulasan disetujui.`);
  } catch (error) {
    console.error("Approved reviews could not be loaded.", error);
    setReviewStatus(`${error.message} Ulasan tidak akan ditampilkan tanpa verifikasi layanan.`, true);
    reviewList.replaceChildren();
  }
}

async function loadReviewConfiguration() {
  try {
    const response = await fetch("/api/reviews/config", { headers: { accept: "application/json" } });
    const result = await readJsonResponse(response);
    if (!result.enabled || !result.turnstileSiteKey) {
      setSubmissionConfigured(false, "Formulir ulasan belum diaktifkan. Hubungi Tama melalui WhatsApp untuk saat ini.");
      return;
    }
    turnstileSiteKey = result.turnstileSiteKey;
    setSubmissionConfigured(true, "Formulir ulasan dapat digunakan. Verifikasi keamanan akan dimuat saat formulir dibuka.");
    setSubmissionEnabled(false);
  } catch (error) {
    console.error("Review submission configuration could not be loaded.", error);
    setSubmissionConfigured(false, `${error.message} Formulir ulasan belum dapat digunakan.`);
    setSubmissionEnabled(false, `${error.message} Formulir ulasan belum dapat digunakan.`);
  }
}

function getSelectedPhotos() {
  const selected = [
    { kind: "customer", input: formInputs.customerPhoto },
    { kind: "vehicle", input: formInputs.vehiclePhoto },
  ].filter(({ input }) => input.files?.[0]);
  for (const { input } of selected) {
    const file = input.files[0];
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      throw new Error("Gunakan foto JPG, PNG, atau WebP.");
    }
    if (file.size < 1 || file.size > 5 * 1024 * 1024) {
      throw new Error("Ukuran setiap foto maksimal 5 MB.");
    }
  }
  return selected;
}

reviewFormPanel.addEventListener("toggle", () => {
  if (reviewFormPanel.open && submissionConfigured) {
    loadTurnstile(turnstileSiteKey)
      .then(() => setTurnstileAvailability(turnstileAvailableMessage))
      .catch(handleTurnstileLoadFailure);
  }
});

reviewForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (pendingPhotoUploads) {
    try {
      pendingPhotoUploads.photos = getSelectedPhotos()
        .map(({ kind, input }) => ({ kind, file: input.files[0] }));
    } catch (error) {
      setFormStatus(error.message, true);
      return;
    }
    reviewSubmit.disabled = true;
    setFormStatus("Mencoba mengunggah foto ke ulasan yang sudah diterima...");
    await uploadPendingPhotos();
    return;
  }
  if (!submissionEnabled || !turnstileToken) {
    setFormStatus("Selesaikan verifikasi keamanan sebelum mengirim.", true);
    return;
  }
  if (!reviewForm.reportValidity()) return;

  let selectedPhotos;
  try {
    selectedPhotos = getSelectedPhotos();
  } catch (error) {
    setFormStatus(error.message, true);
    return;
  }

  reviewSubmit.disabled = true;
  setFormStatus("Mengirim ulasan untuk ditinjau...");
  let createdReview;
  try {
    const response = await fetch("/api/reviews", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        "idempotency-key": getSubmissionKey(),
      },
      body: JSON.stringify({
        customerName: formInputs.customerName.value,
        vehicle: formInputs.vehicle.value,
        rating: formInputs.rating.value,
        testimonial: formInputs.testimonial.value,
        consent: formInputs.consent.checked,
        website: formInputs.website.value,
        turnstileToken,
        photos: selectedPhotos.map(({ kind, input }) => ({
          kind,
          contentType: input.files[0].type,
          size: input.files[0].size,
        })),
      }),
    });
    createdReview = await readJsonResponse(response);
  } catch (error) {
    console.error("Review submission failed.", error);
    setFormStatus(error.message, true);
    reviewSubmit.disabled = false;
    if (turnstileWidget !== undefined) window.turnstile.reset(turnstileWidget);
    turnstileToken = "";
    return;
  }

  pendingPhotoUploads = {
    reviewId: createdReview.reviewId,
    uploads: createdReview.uploads,
    photos: selectedPhotos.map(({ kind, input }) => ({ kind, file: input.files[0] })),
  };
  turnstileToken = "";
  if (turnstileWidget !== undefined) window.turnstile.reset(turnstileWidget);
  if (pendingPhotoUploads.uploads.length) {
    reviewSubmitLabel.textContent = "Coba unggah foto lagi ";
    await uploadPendingPhotos();
    return;
  }
  await uploadPendingPhotos();
});

await Promise.allSettled([loadReviewConfiguration(), loadApprovedReviews()]);

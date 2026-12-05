import { siteConfig } from "./data/site.config.js";

const contact = document.querySelector("#about-contact-wa");
if (!contact) throw new Error("About contact link is missing.");
contact.href = siteConfig.waHelper.generateLink("general");

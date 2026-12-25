/* GBD Firebase environment routing.
   Cloudflare Pages review previews use the isolated gbd-rebuild project.
   All other hosts retain the existing production Firebase project.
   This file contains public web-app configuration only; never put service-account
   credentials or private keys here. */
(function () {
  "use strict";
  const host = window.location.hostname.toLowerCase();
  const isReviewPreview =
    host === "gbd-rebuild-preview.pages.dev" ||
    host.endsWith(".gbd-rebuild-preview.pages.dev");

  const production = {
    apiKey: "AIzaSyBdPWgxqj_U-POdG6M6uh48Aa08g7nS8IA",
    authDomain: "global-business-director-7b2ee.firebaseapp.com",
    projectId: "global-business-director-7b2ee",
    storageBucket: "global-business-director-7b2ee.firebasestorage.app",
    messagingSenderId: "733831199717",
    appId: "1:733831199717:web:c63e396c42e1983373cd0c",
    measurementId: "G-6HS6X3TER0"
  };

  const review = {
    apiKey: "AIzaSyAmzQFX4YLv-CjWUzI3REkaxMzCyeWiM-U",
    authDomain: "gbd-rebuild.firebaseapp.com",
    databaseURL: "https://gbd-rebuild-default-rtdb.firebaseio.com",
    projectId: "gbd-rebuild",
    storageBucket: "gbd-rebuild.firebasestorage.app",
    messagingSenderId: "976762338288",
    appId: "1:976762338288:web:f84bbd49338b1b08affb35"
  };

  window.GBD_FIREBASE_CONFIG = isReviewPreview ? review : production;
  window.GBD_FIREBASE_ENVIRONMENT = isReviewPreview ? "review" : "production";

  // Prevent review-preview uploads from writing into the shared production
  // Cloudinary account. Enable only after a dedicated test upload preset exists.
  if (isReviewPreview) {
    const originalFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      const url = typeof input === "string" ? input : input && input.url;
      if (typeof url === "string" &&
          /^https:\/\/api\.cloudinary\.com\/v1_1\/[^/]+\/(?:image|auto|video)\/upload(?:[?#]|$)/i.test(url)) {
        return Promise.reject(new Error(
          "Media uploads are disabled in the GBD review preview until a separate test upload destination is configured."
        ));
      }
      return originalFetch(input, init);
    };
  }

})();
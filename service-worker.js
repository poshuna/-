const SHELL_CACHE = "den-shell-v4";
const PDF_CACHE = "den-exam-pdfs-v1";
const SHELL = ["./", "./index.html", "./catalog.js", "./answer-keys.js", "./manifest.webmanifest", "./icon.svg", "./mobile.css", "./pdf-mobile.js", "./pdfjs-assets.js", "./vendor/pdfjs/legacy/pdf.min.mjs", "./vendor/pdfjs/legacy/pdf.worker.min.mjs"];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(SHELL_CACHE).then(cache => cache.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith("den-") && ![SHELL_CACHE, PDF_CACHE].includes(key)).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("message", event => {
  if (event.data?.type !== "CACHE_EXAMS") return;
  const port = event.ports?.[0];
  event.waitUntil((async () => {
    const files = event.data.files || [];
    const cache = await caches.open(PDF_CACHE);
    let complete = 0;
    const failures = [];
    let next = 0;
    async function saveNext() {
      while (next < files.length) {
        const file = files[next++];
        try {
          const request = new Request(new URL(file, self.registration.scope));
          if (!await cache.match(request)) {
            const response = await fetch(request);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            await cache.put(request, response.clone());
          }
        } catch (error) {
          failures.push({file, message:error.message});
        }
        complete++;
        port?.postMessage({type:"CACHE_PROGRESS", complete, total:files.length, failures:failures.length});
      }
    }
    await Promise.all(Array.from({length: 4}, saveNext));
    port?.postMessage({type:"CACHE_DONE", complete, total:files.length, failures});
  })());
});

async function rangeResponse(request, cached) {
  const range = request.headers.get("Range");
  const match = /^bytes=(\d+)-(\d*)$/.exec(range || "");
  if (!match) return cached;
  const bytes = await cached.arrayBuffer();
  const start = Number(match[1]);
  const end = match[2] ? Math.min(Number(match[2]), bytes.byteLength - 1) : bytes.byteLength - 1;
  if (start >= bytes.byteLength || start > end) return new Response(null, {status:416, headers:{"Content-Range":`bytes */${bytes.byteLength}`}});
  return new Response(bytes.slice(start, end + 1), {status:206, headers:{
    "Content-Type":cached.headers.get("Content-Type") || "application/pdf",
    "Content-Length":String(end - start + 1),
    "Content-Range":`bytes ${start}-${end}/${bytes.byteLength}`,
    "Accept-Ranges":"bytes"
  }});
}

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || request.method !== "GET") return;
  event.respondWith((async () => {
    const cache = await caches.open(PDF_CACHE);
    if (request.headers.has("Range")) {
      const fullRequest = new Request(request.url, {method:"GET"});
      const cached = await cache.match(fullRequest);
      if (cached) return rangeResponse(request, cached);
    }
    const cached = await caches.match(request);
    if (cached) return cached;
    try { return await fetch(request); }
    catch (error) {
      if (request.mode === "navigate") return (await caches.match("./index.html")) || Response.error();
      return Response.error();
    }
  })());
});



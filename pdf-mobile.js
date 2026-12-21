const mobile = window.matchMedia('(max-width: 800px)');
const viewers = new Map();
const asset = name => new URL(`./vendor/pdfjs/${name}`, import.meta.url).href;
let libraryPromise;

function getLibrary() {
  if (!libraryPromise) {
    libraryPromise = import('./vendor/pdfjs/legacy/pdf.min.mjs').then(lib => {
      lib.GlobalWorkerOptions.workerSrc = asset('legacy/pdf.worker.min.mjs');
      return lib;
    });
  }
  return libraryPromise;
}

class MobilePdf {
  constructor(frame) {
    this.frame = frame;
    this.host = frame.parentElement;
    this.generation = 0;
    this.renderId = 0;
    this.page = 1;
    this.zoom = 1;
    this.lastWidth = 0;
    this.wrapper = document.createElement('div');
    this.wrapper.className = 'mobile-pdf';
    this.wrapper.innerHTML = `<div class="mobile-pdf-tools">
      <button type="button" data-prev aria-label="PDFの前のページ">←</button>
      <label>ページ <input data-page type="number" min="1" value="1" inputmode="numeric"></label>
      <span data-total></span>
      <button type="button" data-next aria-label="PDFの次のページ">→</button>
      <button type="button" data-zoom>拡大</button>
      <a data-link target="_blank" rel="noopener">別タブ ↗</a>
    </div><div class="mobile-pdf-scroll" tabindex="0"><div class="mobile-pdf-status" aria-live="polite">PDFを読み込んでいます…</div></div>`;
    frame.after(this.wrapper);
    this.host.classList.add('has-mobile-pdf');
    this.find = selector => this.wrapper.querySelector(selector);
    this.scroll = this.find('.mobile-pdf-scroll');
    this.find('[data-prev]').onclick = () => this.go(this.page - 1);
    this.find('[data-next]').onclick = () => this.go(this.page + 1);
    this.find('[data-page]').onchange = event => this.go(Number(event.target.value));
    this.find('[data-zoom]').onclick = () => {
      this.zoom = this.zoom === 1 ? 1.75 : 1;
      this.find('[data-zoom]').textContent = this.zoom === 1 ? '拡大' : '幅に合わせる';
      this.draw();
    };
    this.resize = new ResizeObserver(() => this.onResize());
    this.resize.observe(this.scroll);
    this.update();
  }

  update() {
    const source = this.frame.getAttribute('src');
    if (!source || source === this.source) return;
    this.source = source;
    this.generation++;
    this.renderId++;
    this.renderTask?.cancel();
    this.loading?.destroy();
    this.doc = null;
    this.zoom = 1;
    this.find('[data-zoom]').textContent = '拡大';
    const url = new URL(source, document.baseURI);
    const match = url.hash.match(/(?:^#|&)page=(\d+)/);
    this.page = match ? Number(match[1]) : 1;
    this.find('[data-link]').href = url.href;
    url.hash = '';
    this.url = url.href;
    this.scroll.innerHTML = '<div class="mobile-pdf-status" aria-live="polite">PDFを読み込んでいます…</div>';
    this.start();
  }

  onResize() {
    const width = this.scroll.clientWidth;
    if (!width || width === this.lastWidth) return;
    this.lastWidth = width;
    if (this.doc) this.draw();
    else this.start();
  }

  async start() {
    if (!this.url || !this.scroll.clientWidth || this.starting === this.generation) return;
    const generation = this.generation;
    this.starting = generation;
    try {
      const lib = await getLibrary();
      if (generation !== this.generation) return;
      const loading = lib.getDocument({url: this.url,
        cMapUrl: asset('cmaps/'), cMapPacked: true,
        standardFontDataUrl: asset('standard_fonts/'),
        wasmUrl: asset('wasm/'), iccUrl: asset('iccs/')});
      this.loading = loading;
      const doc = await loading.promise;
      if (generation !== this.generation) { await loading.destroy(); return; }
      this.doc = doc;
      this.page = Math.max(1, Math.min(this.page, doc.numPages));
      this.draw();
    } catch (error) {
      if (generation !== this.generation) return;
      this.scroll.innerHTML = '<div class="mobile-pdf-status">PDFを表示できませんでした。上の「別タブ」から開けます。</div>';
    }
  }

  go(page) {
    if (!this.doc || !Number.isFinite(page)) return;
    this.page = Math.max(1, Math.min(Math.round(page), this.doc.numPages));
    this.scroll.scrollTop = 0;
    this.scroll.scrollLeft = 0;
    this.draw();
  }

  async draw() {
    if (!this.doc || !this.scroll.clientWidth) return;
    const id = ++this.renderId;
    this.renderTask?.cancel();
    const doc = this.doc;
    const pageNo = this.page;
    this.find('[data-page]').value = pageNo;
    this.find('[data-page]').max = doc.numPages;
    this.find('[data-total]').textContent = `/ ${doc.numPages}`;
    this.find('[data-prev]').disabled = pageNo <= 1;
    this.find('[data-next]').disabled = pageNo >= doc.numPages;
    try {
      const page = await doc.getPage(pageNo);
      if (id !== this.renderId) return;
      const base = page.getViewport({scale: 1});
      const viewport = page.getViewport({scale: this.scroll.clientWidth / base.width * this.zoom});
      const density = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(8000000 / (viewport.width * viewport.height)));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width * density));
      canvas.height = Math.max(1, Math.floor(viewport.height * density));
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;
      canvas.setAttribute('aria-label', `PDF ${pageNo}ページ`);
      const context = canvas.getContext('2d', {alpha: false});
      const task = page.render({canvas, canvasContext: context, viewport,
        transform: density === 1 ? null : [density, 0, 0, density, 0, 0]});
      this.renderTask = task;
      await task.promise;
      if (id === this.renderId) this.scroll.replaceChildren(canvas);
    } catch (error) {
      if (id === this.renderId && error?.name !== 'RenderingCancelledException') {
        this.scroll.innerHTML = '<div class="mobile-pdf-status">ページを表示できませんでした。別タブで開いてください。</div>';
      }
    }
  }

  destroy() {
    this.generation++;
    this.renderId++;
    this.renderTask?.cancel();
    this.loading?.destroy();
    this.resize.disconnect();
    this.wrapper.remove();
    this.host.classList.remove('has-mobile-pdf');
  }
}

function scan(root = document) {
  for (const [frame, viewer] of viewers) {
    if (!frame.isConnected || !mobile.matches) { viewer.destroy(); viewers.delete(frame); }
  }
  if (!mobile.matches || !/^https?:$/.test(location.protocol)) return;
  const frames = root.matches?.('.pdf-frame iframe') ? [root] : [...(root.querySelectorAll?.('.pdf-frame iframe') || [])];
  for (const frame of frames) {
    if (viewers.has(frame)) viewers.get(frame).update();
    else if (frame.getAttribute('src')) viewers.set(frame, new MobilePdf(frame));
  }
}

new MutationObserver(records => {
  for (const record of records) {
    if (record.type === 'attributes') scan(record.target);
    else {
      for (const node of record.addedNodes) if (node.nodeType === 1) scan(node);
      if (record.removedNodes.length) scan(document);
    }
  }
}).observe(document.documentElement, {subtree:true, childList:true, attributes:true, attributeFilter:['src']});
mobile.addEventListener('change', () => scan());
scan();

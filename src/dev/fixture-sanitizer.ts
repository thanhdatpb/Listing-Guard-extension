const emailPattern = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/giu;
const phonePattern = /(?<!\w)\+?\d[\d\s().-]{7,}\d(?!\w)/gu;
const bearerPattern = /\bBearer\s+[A-Z0-9._~+/-]+=*/giu;
const tokenAssignmentPattern = /\b(?:api[_ -]?key|token|secret|authorization|csrf|session)(\s*[:=]\s*)["']?[^\s"'<>;,]+/giu;
const imageUrlPattern = /https?:\/\/[^\s"'<>)]*(?:\.png|\.jpe?g|\.gif|\.webp|\.avif|\.svg)(?:[?#][^\s"'<>)]*)?/giu;

function sanitizeUrlValue(value: string): string {
  return value
    .replace(/(\/(?:listing|listings|shop|shops)\/)(\d+)(?=\/|[?#]|$)/giu, '$1*')
    .replace(/(\/listing-editor\/(?:edit|copy)\/)\d+(?=\/|[?#]|$)/giu, '$1*')
    .replace(/([?&](?:listing|shop)(?:_?id)=)[^&#]*/giu, '$1*')
    .replace(/([?&](?:access[_-]?token|token|api[_-]?key|secret|auth|email|session|csrf)=)[^&#]*/giu, '$1[redacted]')
    .replace(/(https?:\/\/)[^/@\s]+@/giu, '$1[redacted]@');
}

function sanitizeText(value: string): string {
  return sanitizeUrlValue(value)
    .replace(bearerPattern, '[redacted token]')
    .replace(tokenAssignmentPattern, (_match, separator: string) => `[redacted]${separator}`)
    .replace(emailPattern, '[email removed]')
    .replace(phonePattern, '[phone removed]')
    .replace(imageUrlPattern, '[image URL removed]')
    .replace(/\b\d{7,}\b/gu, '*');
}

function isImageUrl(value: string): boolean {
  return /(?:\.png|\.jpe?g|\.gif|\.webp|\.avif|\.svg)(?:[?#]|$)|etsystatic\.com\/.*\/il\//iu.test(value);
}

function replaceEditableText(element: Element): void {
  const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  for (const node of nodes) {
    if (node.textContent?.trim()) node.textContent = 'Văn bản mẫu';
  }
}

export interface SanitizedFixture {
  html: string;
  sourceUrl: string;
}

const editableSelector = '[contenteditable]:not([contenteditable="false"]), [role="textbox"]';
const nonTextTypes = ['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'image'];

function* documentParts(root: Document | DocumentFragment): Generator<Document | DocumentFragment> {
  yield root;
  for (const template of root.querySelectorAll('template')) yield* documentParts(template.content);
}

function fieldValues(source: Document): Set<string> {
  const values = new Set<string>();
  function collect(value: string | null): void {
    if (value?.trim()) {
      values.add(value);
      values.add(value.trim());
    }
  }
  for (const part of documentParts(source)) {
    for (const input of part.querySelectorAll('input')) {
      if (nonTextTypes.includes(input.type)) continue;
      collect(input.value);
      collect(input.getAttribute('value'));
    }
    for (const textarea of part.querySelectorAll('textarea')) {
      collect(textarea.value);
      collect(textarea.defaultValue);
    }
    for (const editable of part.querySelectorAll(editableSelector)) collect(editable.textContent);
  }
  return values;
}

export function sanitizeFixtureHtml(html: string, pageUrl: string): SanitizedFixture {
  return sanitizeFixtureDocument(new DOMParser().parseFromString(html, 'text/html'), pageUrl);
}

export function sanitizeFixtureDocument(source: Document, pageUrl: string): SanitizedFixture {
  const values = [...fieldValues(source)].sort((a, b) => b.length - a.length);
  const pattern = values.length
    ? new RegExp(values.map((value) => value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')).join('|'), 'gu')
    : null;
  const redact = (value: string) => pattern ? value.replace(pattern, '[dữ liệu mẫu]') : value;
  const parsed = source.cloneNode(true) as Document;
  const sourceUrl = sanitizeText(redact(pageUrl)).replace(/[\r\n]/gu, '').replace(/--/gu, '-');

  for (const part of documentParts(parsed)) sanitizePart(part, redact);
  const htmlOutput = `<!doctype html>\n<!-- Source URL: ${sourceUrl} -->\n${parsed.documentElement.outerHTML}`;
  return { html: htmlOutput, sourceUrl };
}

function sanitizePart(part: Document | DocumentFragment, redact: (value: string) => string): void {
  part.querySelectorAll('script, iframe, object, embed, noscript').forEach((element) => element.remove());
  const documentRef = part instanceof Document ? part : part.ownerDocument;
  const walker = documentRef.createTreeWalker(part, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_COMMENT);
  while (walker.nextNode()) {
    const node = walker.currentNode as CharacterData;
    node.data = sanitizeText(redact(node.data));
  }
  for (const element of part.querySelectorAll('*')) {
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase();
      if (name.startsWith('on')) {
        element.removeAttribute(attribute.name);
      } else if (/token|secret|api[_-]?key|authorization|csrf|session/iu.test(name)) {
        element.setAttribute(attribute.name, '[redacted]');
      } else if (name === 'srcset' || (name === 'src' && ['IMG', 'SOURCE'].includes(element.tagName))
        || ((name === 'href' || name.startsWith('data-')) && isImageUrl(attribute.value))) {
        element.removeAttribute(attribute.name);
      } else {
        element.setAttribute(attribute.name, sanitizeText(redact(attribute.value)));
      }
    }

    if (element instanceof HTMLInputElement) {
      if (element.type.toLowerCase() === 'hidden') {
        element.removeAttribute('value');
      } else if (!nonTextTypes.includes(element.type)) {
        element.setAttribute('value', element.type === 'email' ? 'seller@example.invalid' : 'Dữ liệu mẫu');
      }
    } else if (element instanceof HTMLTextAreaElement) {
      element.textContent = 'Mô tả mẫu';
    }
    if (element.matches(editableSelector)) {
      replaceEditableText(element);
    }
  }
}

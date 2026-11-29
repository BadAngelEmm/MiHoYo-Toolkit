'use strict';

/**
 * 极简 HTML → Markdown。针对米哈游公告/新闻的常见结构（p / img / strong / a / br / li / h1-6）。
 */

function decodeEntities(s) {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

function escapeMd(text) {
  return text.replace(/([\\`*_{}[\]()#+\-.!|>])/g, (m) => (m === '>' ? '\\>' : `\\${m}`));
}

function htmlToMarkdown(html, opts = {}) {
  const resolve = opts.resolveImage || ((u) => u);
  const src = String(html || '');
  const tokens = src.match(/<[^>]+>|[^<]+/g) || [];
  let out = '';
  const listStack = [];
  let linkHref = null;
  let linkText = '';
  let inPre = false;

  const blank = (n = 2) => {
    const s = out.replace(/[ \t]+$/gm, '');
    const trailing = (s.match(/\n*$/) || [''])[0].length;
    if (trailing < n) out += '\n'.repeat(n - trailing);
  };

  const emit = (text) => {
    if (!text) return;
    const decoded = decodeEntities(text).replace(/\s+/g, ' ');
    if (!decoded.trim() && decoded !== ' ') return;
    if (linkHref != null) {
      linkText += decoded;
      return;
    }
    out += escapeMd(decoded);
  };

  for (const tok of tokens) {
    if (!tok.startsWith('<')) {
      emit(tok);
      continue;
    }
    const closing = tok.startsWith('</');
    const m = tok.match(/^<\/?\s*([a-zA-Z0-9]+)/);
    if (!m) continue;
    const tag = m[1].toLowerCase();
    const selfClosing = /\/>$/.test(tok);

    switch (tag) {
      case 'br':
        out += '\n';
        break;
      case 'p':
        if (closing) blank(2);
        else blank(2);
        break;
      case 'div':
      case 'section':
        if (closing) blank(2);
        break;
      case 'h1':
      case 'h2':
      case 'h3':
      case 'h4':
      case 'h5':
      case 'h6': {
        const level = Number(tag[1]);
        if (closing) blank(2);
        else {
          blank(2);
          out += `${'#'.repeat(level)} `;
        }
        break;
      }
      case 'strong':
      case 'b':
        out += '**';
        break;
      case 'em':
      case 'i':
        out += '*';
        break;
      case 'del':
      case 's':
        out += '~~';
        break;
      case 'code':
        if (!inPre) out += '`';
        break;
      case 'pre':
        if (closing) {
          out += '\n```\n';
          inPre = false;
        } else {
          blank(2);
          out += '```\n';
          inPre = true;
        }
        break;
      case 'ul':
      case 'ol':
        if (closing) {
          listStack.pop();
          blank(2);
        } else {
          blank(1);
          listStack.push(tag);
        }
        break;
      case 'li': {
        if (closing) out += '\n';
        else {
          out += '\n' + '  '.repeat(Math.max(0, listStack.length - 1)) + (listStack[listStack.length - 1] === 'ol' ? '1. ' : '- ');
        }
        break;
      }
      case 'blockquote':
        if (closing) blank(2);
        else {
          blank(2);
          out += '> ';
        }
        break;
      case 'hr':
        blank(2);
        out += '---\n';
        break;
      case 'a': {
        if (closing) {
          const href = linkHref || '';
          const text = linkText.trim();
          if (text) out += `[${text}](${href})`;
          else if (href) out += `<${href}>`;
          linkHref = null;
          linkText = '';
        } else {
          const href = (tok.match(/href\s*=\s*["']([^"']*)["']/i) || [])[1] || '';
          linkHref = href;
          linkText = '';
        }
        break;
      }
      case 'img': {
        if (selfClosing || !closing) {
          const raw = (tok.match(/src\s*=\s*["']([^"']*)["']/i) || [])[1] || '';
          const alt = (tok.match(/alt\s*=\s*["']([^"']*)["']/i) || [])[1] || '图片';
          if (raw) {
            const local = resolve(raw);
            out += `\n\n![${alt}](${local})\n\n`;
          }
        }
        break;
      }
      case 'video': {
        if (!closing) {
          const v = (tok.match(/src\s*=\s*["']([^"']*)["']/i) || [])[1] || '';
          if (v) out += `\n\n[视频](${resolve(v)})\n\n`;
        }
        break;
      }
      case 'table':
        if (closing) blank(2);
        else blank(2);
        break;
      case 'tr':
        if (closing) out += '|\n';
        break;
      case 'td':
      case 'th':
        if (closing) out += ' | ';
        else if (out && !out.endsWith('| ') && !out.endsWith('\n')) out += '| ';
        else out += '| ';
        break;
      default:
        break;
    }
  }

  return out
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\*\*\*\*/g, '**')
    .trim();
}

module.exports = { htmlToMarkdown, decodeEntities };

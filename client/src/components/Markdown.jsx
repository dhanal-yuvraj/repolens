import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import { safeUrl } from '../utils/safeUrl.js';

/**
 * Safe Markdown rendering for untrusted content.
 * - `allowHtml`: parse embedded HTML (READMEs use it for layout) but run it
 *   through rehype-sanitize's GitHub-style allowlist, which strips scripts,
 *   event handlers, iframes, forms, styles and javascript: URLs.
 * - `resolveUrl`: rewrite relative links/images; anything that is not
 *   http(s), mailto or an in-page anchor is dropped.
 * - `restricted`: for model-generated text (AI answers). Images are never
 *   loaded (they could beacon to third parties) and only links to github.com
 *   stay clickable; any other link is shown as plain text with its URL.
 */
function isGithubUrl(href) {
  try {
    const u = new URL(href);
    return u.protocol === 'https:' && (u.hostname === 'github.com' || u.hostname.endsWith('.github.com'));
  } catch {
    return false;
  }
}

const schema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    img: [...(defaultSchema.attributes.img || []), 'align', 'width', 'height'],
    p: [...(defaultSchema.attributes.p || []), 'align'],
    div: [...(defaultSchema.attributes.div || []), 'align'],
  },
};

export default function Markdown({ children, allowHtml = false, resolveUrl, restricted = false }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      rehypePlugins={allowHtml ? [rehypeRaw, [rehypeSanitize, schema]] : [[rehypeSanitize, schema]]}
      skipHtml={!allowHtml}
      urlTransform={(url, key) => safeUrl(url, resolveUrl, key)}
      components={{
        a: ({ node: _node, href, children: kids, ...rest }) =>
          restricted && !isGithubUrl(href) ? (
            <span className="untrusted-link">{kids}{href && !href.startsWith('#') ? <span className="muted"> ({href})</span> : null}</span>
          ) : href && href.startsWith('#') ? (
            <a href={href} {...rest}>{kids}</a>
          ) : (
            <a href={href} target="_blank" rel="noopener noreferrer nofollow" {...rest}>{kids}</a>
          ),
        img: ({ node: _node, src, alt, ...rest }) =>
          restricted ? (alt ? <span className="muted">[image: {alt}]</span> : null) : src ? <img src={src} alt={alt || ''} loading="lazy" referrerPolicy="no-referrer" {...rest} /> : null,
      }}
    >
      {children}
    </ReactMarkdown>
  );
}

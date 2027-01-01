'use client';
import { copyText } from './ui';

export default function CodeBlock({ code }) {
  return (
    <div className="copyable">
      <button className="btn btn-sm copy-btn" onClick={() => copyText(code)}>Salin</button>
      <pre className="code">{code}</pre>
    </div>
  );
}

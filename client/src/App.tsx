import { useState } from "react";

const fields = [
  { id: "title", type: "text", label: "Title", required: true },
  { id: "body", type: "text", label: "Body", required: true },
  { id: "featured", type: "boolean", label: "Featured", required: false }
];

export default function App() {
  const [published, setPublished] = useState(false);

  return (
    <main className="cms-shell">
      <aside>
        <h1>Headless CMS</h1>
        <button className="active">Article</button>
        <button>Author</button>
        <button>Landing Page</button>
      </aside>
      <section className="workspace">
        <header>
          <h2>Article Schema</h2>
          <button onClick={() => setPublished(true)}>{published ? "Published" : "Publish entry"}</button>
        </header>
        <div className="fields">
          {fields.map((field) => (
            <article key={field.id}>
              <strong>{field.label}</strong>
              <span>{field.type}{field.required ? " / required" : ""}</span>
            </article>
          ))}
        </div>
        <pre>{`GET /public/v1/spaces/docs-site/entries/article\nAuthorization: Bearer cms_...`}</pre>
      </section>
    </main>
  );
}

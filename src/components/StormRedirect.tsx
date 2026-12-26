"use client";

import Link from "next/link";
import { useEffect } from "react";
import MaterialIcon from "@/components/MaterialIcon";

/**
 * Static redirect page for old storm URLs (e.g. /sturm/2024-08-12).
 * Works without a server: meta refresh, JavaScript replace and a visible link.
 */
export default function StormRedirect({ to, title }: { to: string; title: string }) {
  const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
  const href = `${base}${to}${base && !to.endsWith("/") ? "/" : ""}`;

  useEffect(() => {
    window.location.replace(href);
  }, [href]);

  return (
    <main className="page">
      <meta httpEquiv="refresh" content={`0; url=${href}`} />
      <div className="card" style={{ marginTop: 12 }}>
        <h1>{title}</h1>
        <p className="muted">
          Diese Adresse ist veraltet. Die Seite hat jetzt eine neue Adresse. Du wirst
          weitergeleitet.
        </p>
        <p style={{ marginBottom: 0 }}>
          <Link href={to}>
            Weiter zur neuen Seite
            <MaterialIcon name="arrow_forward" className="material-icon-inline" />
          </Link>
        </p>
      </div>
    </main>
  );
}

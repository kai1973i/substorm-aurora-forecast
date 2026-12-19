import { readFileSync } from "node:fs";
import { join } from "node:path";
import { notFound } from "next/navigation";
import StormDetail, { type StormDetailData } from "@/components/StormDetail";
import StormRedirect from "@/components/StormRedirect";
import { readStormsIndex } from "@/lib/storm-index";

export const dynamicParams = false;

/** Current storm slugs plus old slugs that redirect to the current page. */
export function generateStaticParams(): { slug: string }[] {
  const index = readStormsIndex();
  const canonical = index.storms.map((s) => ({ slug: s.slug }));
  const aliases = (index.aliases ?? []).map((a) => ({ slug: a.from }));
  return [...canonical, ...aliases];
}

function resolveSlug(slug: string): { target: string; alias: boolean } | null {
  if (!/^\d{4}-\d{2}-\d{2}(-\d{2})?$/.test(slug)) return null;
  const index = readStormsIndex();
  if (index.storms.some((s) => s.slug === slug)) return { target: slug, alias: false };
  const alias = (index.aliases ?? []).find((a) => a.from === slug);
  if (alias && index.storms.some((s) => s.slug === alias.to)) {
    return { target: alias.to, alias: true };
  }
  return null;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const resolved = resolveSlug(slug);
  if (!resolved) {
    return { title: "Sturm · Gegenprobe · Substurm-Vorhersage" };
  }
  const meta = readStormsIndex().storms.find((s) => s.slug === resolved.target);
  return {
    title: meta
      ? `${meta.title} · Gegenprobe G1–G5 · Substurm-Vorhersage`
      : "Sturm · Gegenprobe · Substurm-Vorhersage",
    description: meta
      ? `Rückblick auf den geomagnetischen Sturm vom ${meta.dateLabel} (${meta.level}): WINDMI- und Wahrscheinlichkeitsmodell gegen beobachtetes AL.`
      : undefined,
    robots: resolved.alias ? { index: false, follow: true } : undefined,
  };
}

export default async function StormPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const resolved = resolveSlug(slug);
  if (!resolved) notFound();
  const index = readStormsIndex();
  const meta = index.storms.find((s) => s.slug === resolved.target);
  if (!meta) notFound();
  if (resolved.alias) {
    return <StormRedirect to={`/sturm/${resolved.target}`} title={meta.title} />;
  }
  const data = JSON.parse(
    readFileSync(join(process.cwd(), "public/data/storms", `${resolved.target}.json`), "utf8"),
  ) as StormDetailData;
  return <StormDetail data={data} />;
}

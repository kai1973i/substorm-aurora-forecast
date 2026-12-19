import { readFileSync } from "node:fs";
import { join } from "node:path";
import { notFound } from "next/navigation";
import StormDetail, { type StormDetailData } from "@/components/StormDetail";
import { readStormsIndex } from "@/lib/storm-index";

export const dynamicParams = false;

export function generateStaticParams(): { slug: string }[] {
  return readStormsIndex().storms.map((s) => ({ slug: s.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const meta = readStormsIndex().storms.find((s) => s.slug === slug);
  return {
    title: meta
      ? `${meta.title} · Gegenprobe G1–G5 · Substurm-Vorhersage`
      : "Sturm · Gegenprobe · Substurm-Vorhersage",
    description: meta
      ? `Rückblick auf den geomagnetischen Sturm vom ${meta.dateLabel} (${meta.level}): WINDMI- und Wahrscheinlichkeitsmodell gegen beobachtetes AL.`
      : undefined,
  };
}

export default async function StormPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const index = readStormsIndex();
  const meta = index.storms.find((s) => s.slug === slug);
  if (!meta || !/^\d{4}-\d{2}-\d{2}(-\d{2})?$/.test(slug)) notFound();
  const data = JSON.parse(
    readFileSync(join(process.cwd(), "public/data/storms", `${slug}.json`), "utf8"),
  ) as StormDetailData;
  return <StormDetail data={data} />;
}

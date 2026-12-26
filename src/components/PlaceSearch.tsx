"use client";

import MaterialIcon from "@/components/MaterialIcon";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
} from "react";
import {
  MIN_PLACE_QUERY_LENGTH,
  PLACE_SEARCH_LIMIT,
  buildPlaceIndex,
  foldPlaceText,
  searchPlaces,
  type PlaceIndex,
  type PlaceResult,
} from "@/lib/place-search";

type LoadState = "idle" | "loading" | "ready" | "error";

/** One fetch per page session; the JSON is then searched locally on every keystroke. */
let placeIndexPromise: Promise<PlaceIndex> | null = null;

function loadPlaceIndex(): Promise<PlaceIndex> {
  if (!placeIndexPromise) {
    const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
    const url = `${basePath}/data/places.json`;
    placeIndexPromise = fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<unknown>;
      })
      .then(buildPlaceIndex)
      .catch((error: unknown) => {
        placeIndexPromise = null;
        throw error;
      });
  }
  return placeIndexPromise;
}

let regionNames: Intl.DisplayNames | null | undefined;

function countryName(code: string): string {
  if (!code) return "";
  if (regionNames === undefined) {
    try {
      regionNames = new Intl.DisplayNames(["de"], { type: "region" });
    } catch {
      regionNames = null;
    }
  }
  try {
    const name = regionNames?.of(code);
    return name && name !== code ? name : code;
  } catch {
    return code;
  }
}

function fmtCoord(value: number, axis: "lat" | "lon"): string {
  const abs = Math.abs(value).toLocaleString("de-DE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (axis === "lat") return `${abs}° ${value < 0 ? "S" : "N"}`;
  return `${abs}° ${value < 0 ? "W" : "O"}`;
}

function resultMeta(result: PlaceResult): string {
  const nameFolded = foldPlaceText(result.name);
  const regionFolded = foldPlaceText(result.admin1Name);
  const region = regionFolded && !regionFolded.includes(nameFolded) ? result.admin1Name : "";
  return [region, countryName(result.country)].filter(Boolean).join(", ");
}

interface PlaceSearchProps {
  onSelect: (place: { name: string; lat: number; lon: number }) => void;
}

/**
 * Place search above the coordinate fields. Loads the bundled GeoNames extract
 * (public/data/places.json) lazily on first use and searches it in the browser:
 * one static JSON request instead of a geocoding query per keystroke.
 */
export default function PlaceSearch({ onSelect }: PlaceSearchProps) {
  const baseId = useId();
  const inputId = `${baseId}-input`;
  const listId = `${baseId}-list`;
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const indexRef = useRef<PlaceIndex | null>(null);
  const loadStateRef = useRef<LoadState>("idle");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [index, setIndex] = useState<PlaceIndex | null>(null);
  const [loadState, setLoadState] = useState<LoadState>("idle");
  const [selected, setSelected] = useState<PlaceResult | null>(null);

  // Stable callback: a failed fetch waits for the explicit retry button instead of
  // starting a new request on every keystroke or state change.
  const ensureLoaded = useCallback((force = false) => {
    if (indexRef.current || loadStateRef.current === "loading") return;
    if (loadStateRef.current === "error" && !force) return;
    loadStateRef.current = "loading";
    setLoadState("loading");
    loadPlaceIndex().then(
      (loaded) => {
        indexRef.current = loaded;
        loadStateRef.current = "ready";
        setIndex(loaded);
        setLoadState("ready");
      },
      () => {
        loadStateRef.current = "error";
        setLoadState("error");
      },
    );
  }, []);

  useEffect(() => {
    if (foldPlaceText(query).length >= MIN_PLACE_QUERY_LENGTH) ensureLoaded();
  }, [query, ensureLoaded]);

  const normalized = useMemo(() => foldPlaceText(query), [query]);
  const results = useMemo(() => {
    if (!index || normalized.length < MIN_PLACE_QUERY_LENGTH) return [];
    return searchPlaces(index, query, PLACE_SEARCH_LIMIT);
  }, [index, normalized, query]);

  const listVisible = open && loadState === "ready" && results.length > 0;

  const choose = useCallback(
    (result: PlaceResult) => {
      onSelect({ name: result.name, lat: result.lat, lon: result.lon });
      setQuery(result.name);
      setSelected(result);
      setOpen(false);
      setActive(-1);
    },
    [onSelect],
  );

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      ensureLoaded();
      setOpen(true);
      if (results.length > 0) {
        setActive((previous) => (previous < results.length - 1 ? previous + 1 : 0));
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (results.length > 0) {
        setActive((previous) => (previous <= 0 ? results.length - 1 : previous - 1));
      }
    } else if (event.key === "Enter") {
      if (listVisible) {
        event.preventDefault();
        const chosen = results[active >= 0 && active < results.length ? active : 0];
        if (chosen) choose(chosen);
      }
    } else if (event.key === "Escape") {
      setOpen(false);
      setActive(-1);
    }
  };

  let statusText = "";
  if (loadState === "loading") {
    statusText = "Ortsliste wird geladen …";
  } else if (loadState === "error") {
    statusText = "Ortsliste konnte nicht geladen werden.";
  } else if (loadState === "ready" && normalized.length > 0 && normalized.length < MIN_PLACE_QUERY_LENGTH) {
    statusText = `Mindestens ${MIN_PLACE_QUERY_LENGTH} Zeichen eingeben.`;
  } else if (open && loadState === "ready" && normalized.length >= MIN_PLACE_QUERY_LENGTH) {
    statusText =
      results.length === 0
        ? "Kein Ort gefunden. Koordinaten direkt eingeben."
        : `${results.length} Treffer aus der lokalen Ortsliste.`;
  }

  const selectedText =
    selected && !listVisible
      ? `„${selected.name}“ übernommen: ${fmtCoord(selected.lat, "lat")}, ${fmtCoord(selected.lon, "lon")}.`
      : "";

  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    window.setTimeout(() => {
      const root = wrapperRef.current;
      if (root && !root.contains(document.activeElement)) setOpen(false);
    }, 0);
  };

  return (
    <div
      className="place-search"
      ref={wrapperRef}
      data-place-search
      onBlur={handleBlur}
    >
      <label className="place-search-label" htmlFor={inputId}>
        Ort suchen
      </label>
      <div className="place-search-row">
        <input
          id={inputId}
          className="place-search-input"
          data-place-search-input
          type="search"
          value={query}
          placeholder="z. B. Tromsø, Wien, Rovaniemi"
          autoComplete="off"
          enterKeyHint="search"
          spellCheck={false}
          role="combobox"
          aria-expanded={listVisible}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={
            listVisible && active >= 0 && active < results.length
              ? `${baseId}-option-${active}`
              : undefined
          }
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
            setActive(-1);
            setSelected(null);
            ensureLoaded();
          }}
          onFocus={() => {
            setOpen(true);
            ensureLoaded();
          }}
          onKeyDown={handleKeyDown}
        />
      </div>

      {listVisible ? (
        <ul className="place-search-results" id={listId} role="listbox" aria-label="Gefundene Orte">
          {results.map((result, position) => (
            <li
              key={`${result.country}-${result.name}-${result.lat}-${result.lon}-${position}`}
              id={`${baseId}-option-${position}`}
              className="place-search-option"
              role="option"
              aria-selected={active === position}
              data-active={active === position ? "true" : "false"}
              data-place-option={result.name}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActive(position)}
              onClick={() => choose(result)}
            >
              <span className="place-search-main">
                <span className="place-search-name">{result.name}</span>
                {resultMeta(result) ? (
                  <span className="place-search-meta">{resultMeta(result)}</span>
                ) : null}
              </span>
              <span className="place-search-coords">
                {fmtCoord(result.lat, "lat")} · {fmtCoord(result.lon, "lon")}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {statusText ? (
        <p className="place-search-status muted" role="status" data-place-search-status>
          {statusText}
          {loadState === "error" ? (
            <>
              {" "}
              <button
                type="button"
                className="btn-with-icon place-search-retry"
                onClick={() => ensureLoaded(true)}
              >
                <MaterialIcon name="refresh" />
                Erneut laden
              </button>
            </>
          ) : null}
        </p>
      ) : null}
      {selectedText ? (
        <p className="place-search-selected" role="status" data-place-search-selected>
          {selectedText}
        </p>
      ) : null}

      <p className="muted place-search-source">
        Ortsdaten:{" "}
        <a href="https://www.geonames.org/" target="_blank" rel="noreferrer">
          GeoNames
        </a>{" "}
        (CC BY 4.0) · beim ersten Suchen geladen, danach lokal im Browser durchsucht.
      </p>
    </div>
  );
}

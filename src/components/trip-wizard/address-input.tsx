"use client";

import { useEffect, useState } from "react";
import type { GeocodedAddress } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface Suggestion {
  label: string;
  lat: number;
  lon: number;
}

interface AutocompleteFieldProps {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  onChange: (text: string) => void;
  onSelect: (addr: GeocodedAddress) => void;
}

function AutocompleteField({
  id,
  label,
  placeholder,
  value,
  onChange,
  onSelect,
}: AutocompleteFieldProps) {
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const trimmed = value.trim();
    if (trimmed.length < 2) return;

    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/autocomplete?q=${encodeURIComponent(trimmed)}`
        );
        if (!res.ok) return;
        const data = (await res.json()) as { suggestions?: Suggestion[] };
        setSuggestions(data.suggestions ?? []);
      } catch {
        setSuggestions([]);
      }
    }, 200);

    return () => clearTimeout(timer);
  }, [value]);

  return (
    <div className="relative space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium block">
        {label}
      </label>
      <Input
        id={id}
        value={value}
        placeholder={placeholder}
        onChange={(e) => {
          const next = e.target.value;
          onChange(next);
          if (next.trim().length < 2) setSuggestions([]);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        autoComplete="off"
      />
      {open && suggestions.length > 0 && (
        <ul className="absolute z-20 w-full rounded-md border bg-card shadow-md divide-y">
          {suggestions.map((s) => (
            <li key={`${s.label}-${s.lat}-${s.lon}`}>
              <button
                type="button"
                className="w-full text-left px-3 py-2 text-sm hover:bg-accent cursor-pointer"
                onClick={() => {
                  onSelect({
                    label: s.label,
                    coordinates: { latitude: s.lat, longitude: s.lon },
                  });
                  setOpen(false);
                  setSuggestions([]);
                }}
              >
                {s.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface AddressInputProps {
  onSearch: (origin: GeocodedAddress, destination: GeocodedAddress) => void;
}

export function AddressInput({ onSearch }: AddressInputProps) {
  const [originText, setOriginText] = useState("");
  const [destText, setDestText] = useState("");
  const [originSelected, setOriginSelected] = useState<GeocodedAddress | null>(null);
  const [destSelected, setDestSelected] = useState<GeocodedAddress | null>(null);
  const [resolving, setResolving] = useState(false);
  const [error, setError] = useState("");

  async function resolveAddress(
    text: string,
    selected: GeocodedAddress | null
  ): Promise<GeocodedAddress | null> {
    if (selected && selected.label === text) return selected;
    const res = await fetch(`/api/geocode?q=${encodeURIComponent(text.trim())}`);
    if (!res.ok) return null;
    const data = (await res.json()) as { label: string; lat: number; lon: number };
    return {
      label: data.label,
      coordinates: { latitude: data.lat, longitude: data.lon },
    };
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!originText.trim() || !destText.trim()) {
      setError("Syötä sekä lähtöpaikka että määränpää.");
      return;
    }

    setError("");
    setResolving(true);
    try {
      const [origin, dest] = await Promise.all([
        resolveAddress(originText, originSelected),
        resolveAddress(destText, destSelected),
      ]);
      if (!origin || !dest) {
        setError("Osoitetta ei löytynyt HSL-alueelta.");
        return;
      }
      onSearch(origin, dest);
    } catch {
      setError("Osoitehaku epäonnistui.");
    } finally {
      setResolving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <AutocompleteField
        id="origin-input"
        label="Lähtöpaikka"
        placeholder="esim. Kaivokatu 1"
        value={originText}
        onChange={(t) => {
          setOriginText(t);
          setOriginSelected(null);
        }}
        onSelect={(addr) => {
          setOriginText(addr.label);
          setOriginSelected(addr);
        }}
      />

      <AutocompleteField
        id="dest-input"
        label="Määränpää"
        placeholder="esim. Nuuksiontie 84"
        value={destText}
        onChange={(t) => {
          setDestText(t);
          setDestSelected(null);
        }}
        onSelect={(addr) => {
          setDestText(addr.label);
          setDestSelected(addr);
        }}
      />

      {error && <p className="text-sm text-destructive">{error}</p>}

      <Button type="submit" className="w-full cursor-pointer" disabled={resolving}>
        {resolving ? "Haetaan osoitteita..." : "Hae reitit"}
      </Button>
    </form>
  );
}

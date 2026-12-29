"use client";

import { useState } from "react";
import { NAMED_COLORS, VIEWS, VehicleImage, useMakes, useModels, useYears, type ImageResult, type ViewId } from "cargoimg/react";

export function Picker({ hero }: { hero: ImageResult }) {
  const [make, setMake] = useState<string>();
  const [model, setModel] = useState<string>();
  const [year, setYear] = useState<number>();
  const [view, setView] = useState<ViewId>("front_left");
  const [color, setColor] = useState("red");

  const makes = useMakes();
  const models = useModels(make); // waits until a make is picked
  const years = useYears(make, model);

  return (
    <section>
      <select value={make ?? ""} onChange={(e) => (setMake(e.target.value), setModel(undefined), setYear(undefined))}>
        <option value="">Make…</option>
        {makes.data?.map((m) => <option key={m.id} value={m.slug}>{m.name}</option>)}
      </select>
      <select value={model ?? ""} disabled={!models.data} onChange={(e) => (setModel(e.target.value), setYear(undefined))}>
        <option value="">Model…</option>
        {models.data?.map((m) => <option key={m.id} value={m.slug}>{m.name}</option>)}
      </select>
      <select value={year ?? ""} disabled={!years.data} onChange={(e) => setYear(Number(e.target.value))}>
        <option value="">Year…</option>
        {years.data?.map((y) => <option key={y}>{y}</option>)}
      </select>
      <select value={view} onChange={(e) => setView(e.target.value as ViewId)}>
        {VIEWS.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
      </select>
      <select value={color} onChange={(e) => setColor(e.target.value)}>
        {Object.keys(NAMED_COLORS).map((c) => <option key={c}>{c}</option>)}
      </select>

      {make && model && year ? (
        <VehicleImage
          make={make}
          model={model}
          year={year}
          view={view}
          color={color}
          width={1200}
          alt={`${make} ${model} ${year}`}
          aspectRatio="16 / 9"
          fallback={(error) => <p>{error.message}</p>}
        />
      ) : (
        <VehicleImage {...{ make: "daf", model: "xf", year: 2022, view: "front_left", color: "red" }} initialData={hero} alt="DAF XF" />
      )}
    </section>
  );
}

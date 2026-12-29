/**
 * CARGOIMG_API_KEY=cimg_live_… npx tsx examples/quickstart.ts
 * Optional: CARGOIMG_BASE_URL=http://localhost:3000
 */
import { Cargoimg, CargoimgError } from "cargoimg";

const cargoimg = new Cargoimg();

async function main() {
  const me = await cargoimg.me();
  console.log(`Contract "${me.contract.name}": ${me.usage.month} used, ${me.usage.remaining ?? "∞"} remaining`);

  const [make] = await cargoimg.makes();
  if (!make) return console.log("Catalog is empty");
  const [model] = await cargoimg.models(make.slug);
  const [year] = await cargoimg.years(make.slug, model!.slug);

  const ref = { make: make.slug, model: model!.slug, year: year! };
  const { vehicles } = await cargoimg.vehicles(ref);
  const first = vehicles[0];
  const variant = first?.variant_slug ?? first?.variant ?? null;

  const image = await cargoimg.image({ ...ref, variant, view: "front_left", color: "red", width: 1200, plate: "AB-CD-123" });
  console.log(image.image_url, image.warnings);

  const all = await cargoimg.images({ ...ref, variant }, { color: "#1E4B8C", format: "webp", width: 800 });
  for (const result of all) console.log(result.view.padEnd(12), result.image_url);
}

main().catch((error) => {
  if (error instanceof CargoimgError) console.error(`${error.name} [${error.code}] ${error.message}`);
  else console.error(error);
  process.exit(1);
});

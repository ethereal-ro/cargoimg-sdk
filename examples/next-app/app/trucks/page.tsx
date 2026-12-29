import { getVehicleImage, VehicleImageServer } from "cargoimg/next";
import { Picker } from "./picker";

export default async function TrucksPage() {
  // Resolved on the server; pass the result down to skip the client request.
  const hero = await getVehicleImage({ make: "daf", model: "xf", year: 2022, view: "front_left", color: "red" });

  return (
    <main>
      <VehicleImageServer
        make="daf"
        model="xf"
        year={2022}
        view="side_left"
        color="#1E4B8C"
        width={1200}
        alt="DAF XF 2022, side"
        fallback={<p>Image unavailable</p>}
      />
      <Picker hero={hero} />
    </main>
  );
}

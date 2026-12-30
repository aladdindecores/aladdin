import type { CourierTrip } from "./courier-model";

/** A typed fake of one trip, for the tests of the courier and admin pages. */
export function courierTrip(over: Partial<CourierTrip> = {}): CourierTrip {
  return {
    id: "t1",
    state: "assigned",
    kind: "delivery",
    order_id: "11111111-1111-4111-8111-111111111111",
    return_id: null,
    order_number: "MP-000123",
    showroom: { name: "Al Nour Furniture", phone: "+20212345678", address_ar: "شارع مصطفى النحاس", address_en: "Mostafa El Nahas St", governorate_key: "cairo", area_key: null },
    buyer: {
      name: "Mona Hassan", phone: "+201999000009", governorate_key: "cairo", area_key: null, address_text: null,
      address_snapshot: { street: "شارع التسعين", building: "12", floor: "3", apartment: "5" }, latitude: 30.02, longitude: 31.47, note: null,
    },
    collect_egp: 0,
    attempts: 0,
    next_attempt_on: null,
    items: [{ name_ar: "بانوهات خشب مضلعة", name_en: "Fluted wood panels", quantity: 12 }],
    ...over,
  };
}

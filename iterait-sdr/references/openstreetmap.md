# OpenStreetMap prospect search

Free search for businesses by category and place. It runs on the user's machine
and needs no Iterait account, credits or API key.

## Run

```bash
node scripts/osm_search.mjs --place "Cuenca, Ecuador" --tag amenity=dentist \
  --require phone --limit 100 --out leads.json
```

Run it from the skill directory. Requires Node 18.3 or later. Exit code 0 is
success, 1 a failure at the map services, and 2 an invalid flag.

| Flag | Meaning |
|---|---|
| `--place` | Required. City, district or region, with the country: `"Guayaquil, Ecuador"`. |
| `--tag` | Required, repeatable. `key=value` or a bare `key`. Several tags mean any of them. |
| `--name` | Keep only places whose name contains this text. |
| `--require` | Repeatable: `phone`, `email`, `website`. Keeps only leads that have all of them. |
| `--limit` | Default 100, maximum 500. |
| `--format` | `json` (default) or `csv`. |
| `--out` | Output file. Without it the result goes to stdout. |

## Choose the tags

Translate the user's audience into OpenStreetMap tags. Common ones:

| Audience | Tags |
|---|---|
| Restaurants, cafés, bars | `amenity=restaurant`, `amenity=cafe`, `amenity=fast_food`, `amenity=bar` |
| Dentists, clinics, doctors | `amenity=dentist`, `amenity=clinic`, `amenity=doctors`, `healthcare=dentist` |
| Pharmacies, veterinarians | `amenity=pharmacy`, `amenity=veterinary` |
| Beauty and wellness | `shop=hairdresser`, `shop=beauty`, `leisure=fitness_centre` |
| Retail | `shop=clothes`, `shop=supermarket`, `shop=electronics`, or bare `shop` |
| Hotels and lodging | `tourism=hotel`, `tourism=guest_house`, `tourism=hostel` |
| Real estate, insurance, law | `office=estate_agent`, `office=insurance`, `office=lawyer` |
| Car dealers and repair | `shop=car`, `shop=car_repair` |
| Schools and training | `amenity=school`, `amenity=language_school`, `amenity=driving_school` |

When no row fits, look the category up at
`https://wiki.openstreetmap.org/wiki/Map_features` and use its `key=value`.

## Result

```json
{
  "attribution": "© OpenStreetMap contributors",
  "license": "ODbL 1.0",
  "place": { "display_name": "Cuenca, Azuay, Ecuador", "osm_type": "relation", "osm_id": 1234 },
  "query": { "tags": ["amenity=dentist"], "name": null, "require": ["phone"], "limit": 100 },
  "count": 1,
  "leads": [
    {
      "source": "openstreetmap",
      "osm_type": "node",
      "osm_id": 5678,
      "osm_url": "https://www.openstreetmap.org/node/5678",
      "name": "Clínica Dental Sonrisa",
      "category": "amenity=dentist",
      "phone": "+593 7 123 4567",
      "email": null,
      "website": "https://example.com",
      "address": "Av. Solano 12",
      "city": "Cuenca",
      "lat": -2.9,
      "lon": -79.0
    }
  ]
}
```

Places with no name on the map are never returned. A field the map does not
have is `null`. Coverage varies by city: many places
have a name and no phone. Report how many leads have each contact field before
the user plans outreach on them.

When `place.osm_type` is not `relation`, the search used a rectangle around the
place and can include a neighbouring town. Check `city` or `address` on the
leads, or search a province or canton name, which resolves to an exact boundary.
A large area can take over a minute.

## Rules

- Report counts and a few sample names. Do not paste the whole list into chat.
- One search per request. The public OpenStreetMap servers are shared and free;
  do not loop over many cities or tags in a burst. Exit code 1 with a 429 or
  504 means the service is busy: wait a minute and run it once more.
- In CSV output, a text value that a spreadsheet would read as a formula gets
  a leading `'`. Phone numbers are left as they are.
- The data is open under ODbL. Keep the `attribution` line when the list is
  shared or published.
- A phone number on a public map is not consent to receive marketing. These
  leads are a research list. The sender's own rules for first contact still
  apply, and so do opt-outs.
- OpenStreetMap leads are not Iterait contacts. WhatsApp campaigns use
  organization contact ids only, so a lead must first be added as a contact in
  the Iterait app. Never invent a contact id for one.

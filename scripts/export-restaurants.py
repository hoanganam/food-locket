"""Export named restaurants around Ho Chi Minh City from a Geofabrik OSM extract."""

import argparse
import hashlib
import json
from pathlib import Path
import unicodedata

import osmium


AMENITIES = {"restaurant", "fast_food", "food_court"}
BOUNDS = (10.63, 106.49, 10.96, 106.90)
SOURCE = "https://download.geofabrik.de/asia/vietnam.html"
LICENSE = "https://opendatacommons.org/licenses/odbl/1-0/"


class Restaurants(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.places = {}

    def collect(self, tags, lat, lng):
        south, west, north, east = BOUNDS
        if not (south <= lat <= north and west <= lng <= east):
            return

        name = " ".join((tags.get("name:vi") or tags.get("name") or "").split())
        if len(name) < 2 or len(name) > 120:
            return

        address = tags.get("addr:full") or " ".join(
            part for part in (tags.get("addr:housenumber"), tags.get("addr:street")) if part
        )
        address = " ".join(address.split())[:160]
        key = (unicodedata.normalize("NFC", name.casefold()), round(lat, 3), round(lng, 3))
        place = {"name": name, "lat": round(lat, 5), "lng": round(lng, 5)}
        if address:
            place["address"] = address

        previous = self.places.get(key)
        if previous is None or (address and not previous.get("address")):
            self.places[key] = place

    def node(self, node):
        if node.tags.get("amenity") in AMENITIES and node.location.valid():
            self.collect(node.tags, node.location.lat, node.location.lon)

    def way(self, way):
        if way.tags.get("amenity") not in AMENITIES or not way.tags.get("name"):
            return
        locations = [node.location for node in way.nodes if node.location.valid()]
        if locations:
            lats = [location.lat for location in locations]
            lngs = [location.lon for location in locations]
            self.collect(way.tags, (min(lats) + max(lats)) / 2, (min(lngs) + max(lngs)) / 2)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("extract", help="Path to a Vietnam .osm.pbf from Geofabrik")
    parser.add_argument("output", type=Path)
    args = parser.parse_args()

    with osmium.io.Reader(args.extract) as reader:
        timestamp = reader.header().get("osmosis_replication_timestamp")

    extractor = Restaurants()
    extractor.apply_file(args.extract, locations=True)
    if not extractor.places:
        parser.error("The extract did not contain any restaurants in the target area.")

    # Keep each day's pick spread across the city instead of following OSM insertion order.
    rows = [json.dumps(place, ensure_ascii=False) for place in extractor.places.values()]
    rows.sort(key=lambda row: hashlib.sha256(row.encode()).digest())
    metadata = {"source": SOURCE, "license": LICENSE, "snapshot": timestamp}
    with args.output.open("w", encoding="utf-8") as output:
        output.write(json.dumps(metadata)[:-1] + ', "restaurants": [\n')
        output.write(",\n".join(rows))
        output.write("\n]}\n")
    print(f"{len(rows)} restaurants from {timestamp or 'an undated extract'}")


if __name__ == "__main__":
    main()

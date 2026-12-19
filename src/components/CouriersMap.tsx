"use client";

import { useEffect, useRef, useState } from "react";
import { MapContainer, Marker, TileLayer, Tooltip, useMap } from "react-leaflet";
import L from "leaflet";
import { getGoogleMapsBrowserKey, loadGoogleMapsScript, onGoogleMapsAuthFailure } from "@/lib/googleMaps";

/** Centro de Tala, Jalisco. */
const TALA_CENTER: L.LatLngTuple = [20.649348, -103.702294];

const COURIER_ICON = L.icon({
  iconUrl: "/map-icons/ic_delivery.png",
  iconSize: [37, 37],
  iconAnchor: [18, 37],
  tooltipAnchor: [0, -36],
  className: "ewe-map-marker-icon",
});

export type CourierPoint = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  /** La posición es vieja: se dibuja atenuada. */
  stale: boolean;
};

function FocusCourier({ target }: { target: { lat: number; lng: number } | null }) {
  const map = useMap();
  useEffect(() => {
    if (target) map.setView([target.lat, target.lng], 17);
  }, [map, target]);
  return null;
}

type CouriersMapProps = {
  couriers: CourierPoint[];
  /** Único repartidor con el nombre visible. */
  selectedId: string | null;
  onToggle: (id: string) => void;
  /** Centra el mapa solo cuando cambia el objeto, no en cada actualización de GPS. */
  focus: { lat: number; lng: number } | null;
};

/** Google Maps; si no hay llave o Google la rechaza, OpenStreetMap. */
export function CouriersMap(props: CouriersMapProps) {
  const [provider, setProvider] = useState<"loading" | "google" | "osm">("loading");

  useEffect(() => {
    const key = getGoogleMapsBrowserKey();
    if (!key) {
      setProvider("osm");
      return;
    }
    let active = true;
    const offAuth = onGoogleMapsAuthFailure(() => setProvider("osm"));
    loadGoogleMapsScript(key)
      .then(() => active && setProvider("google"))
      .catch(() => active && setProvider("osm"));
    return () => {
      active = false;
      offAuth();
    };
  }, []);

  if (provider === "loading") return <div className="h-full bg-gray-100 animate-pulse" />;
  return provider === "google" ? <GoogleCouriersMap {...props} /> : <OsmCouriersMap {...props} />;
}

function GoogleCouriersMap({ couriers, focus, selectedId, onToggle }: CouriersMapProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<google.maps.Map | null>(null);
  const markersRef = useRef(new Map<string, google.maps.Marker>());
  const onToggleRef = useRef(onToggle);

  useEffect(() => {
    onToggleRef.current = onToggle;
  }, [onToggle]);

  useEffect(() => {
    if (!hostRef.current) return;
    const markers = markersRef.current;
    mapRef.current = new google.maps.Map(hostRef.current, {
      center: { lat: TALA_CENTER[0], lng: TALA_CENTER[1] },
      zoom: 14,
      gestureHandling: "greedy",
      clickableIcons: false,
      mapTypeControl: false,
      streetViewControl: false,
    });
    return () => {
      markers.forEach((marker) => {
        google.maps.event.clearInstanceListeners(marker);
        marker.setMap(null);
      });
      markers.clear();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const markers = markersRef.current;

    const ids = new Set(couriers.map((c) => c.id));
    markers.forEach((marker, id) => {
      if (ids.has(id)) return;
      google.maps.event.clearInstanceListeners(marker);
      marker.setMap(null);
      markers.delete(id);
    });

    for (const c of couriers) {
      let marker = markers.get(c.id);
      if (!marker) {
        marker = new google.maps.Marker({
          map,
          icon: {
            url: "/map-icons/ic_delivery.png",
            scaledSize: new google.maps.Size(37, 37),
            anchor: new google.maps.Point(18, 37),
            labelOrigin: new google.maps.Point(18, -14),
          },
        });
        marker.addListener("click", () => onToggleRef.current(c.id));
        markers.set(c.id, marker);
      }
      marker.setPosition({ lat: c.lat, lng: c.lng });
      marker.setOpacity(c.stale ? 0.5 : 1);
      marker.setLabel(
        c.id === selectedId
          ? {
              text: c.name,
              className: "rounded-md bg-white px-2 py-1 shadow-md",
              color: "#111827",
              fontSize: "12px",
              fontWeight: "600",
            }
          : null
      );
    }
  }, [couriers, selectedId]);

  useEffect(() => {
    if (!focus || !mapRef.current) return;
    mapRef.current.setCenter(focus);
    mapRef.current.setZoom(17);
  }, [focus]);

  return <div ref={hostRef} className="h-full w-full" />;
}

function OsmCouriersMap({ couriers, focus, selectedId, onToggle }: CouriersMapProps) {
  return (
    <MapContainer center={TALA_CENTER} zoom={14} className="h-full w-full" scrollWheelZoom inertia={false}>
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <FocusCourier target={focus} />
      {couriers.map((c) => (
        <Marker
          key={c.id}
          position={[c.lat, c.lng]}
          icon={COURIER_ICON}
          opacity={c.stale ? 0.5 : 1}
          alt={c.name}
          eventHandlers={{ click: () => onToggle(c.id) }}
        >
          {c.id === selectedId && (
            <Tooltip permanent direction="top">
              {c.name}
            </Tooltip>
          )}
        </Marker>
      ))}
    </MapContainer>
  );
}

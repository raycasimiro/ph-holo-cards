import { useCallback, useEffect, useRef, useState } from "react";

const TILT_RANGE = 15;
const CONSENT_KEY = "deviceTiltConsent";
const DISMISS_KEY = "deviceTiltDismissed";

export type TiltStatus =
  | "unsupported"
  | "unprompted"
  | "granted"
  | "denied"
  | "dismissed";

export interface Tilt {
  x: number;
  y: number;
}

type PermissionResult = "granted" | "denied" | "default";

interface DeviceOrientationEventWithPermission {
  requestPermission?: () => Promise<PermissionResult>;
}

function permissionApi(): DeviceOrientationEventWithPermission | null {
  if (typeof window === "undefined" || !("DeviceOrientationEvent" in window)) {
    return null;
  }

  return window.DeviceOrientationEvent as unknown as DeviceOrientationEventWithPermission;
}

function needsPermission(): boolean {
  return typeof permissionApi()?.requestPermission === "function";
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

export function useDeviceTilt(enabled: boolean) {
  const tiltRef = useRef<Tilt | null>(null);
  const [status, setStatus] = useState<TiltStatus>("unsupported");

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    if (
      !("DeviceOrientationEvent" in window) ||
      !window.matchMedia("(pointer: coarse)").matches ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setStatus("unsupported");
      return;
    }

    const persisted = window.localStorage.getItem(CONSENT_KEY);
    if (persisted === "granted") {
      setStatus("granted");
      return;
    }

    if (persisted === "denied") {
      setStatus("denied");
      return;
    }

    if (needsPermission()) {
      if (window.sessionStorage.getItem(DISMISS_KEY) === "1") {
        setStatus("dismissed");
      } else {
        setStatus("unprompted");
      }
    } else {
      // Android / other: no permission gate, attach as soon as enabled.
      setStatus("granted");
    }
  }, []);

  useEffect(() => {
    if (!enabled || status !== "granted") {
      return;
    }

    let calibrated = false;
    let restBeta = 0;

    const handler = (event: DeviceOrientationEvent) => {
      const angle = window.screen?.orientation?.angle ?? 0;
      let beta = event.beta ?? 0;
      let gamma = event.gamma ?? 0;

      if (angle === 90) {
        const t = beta;
        beta = -gamma;
        gamma = t;
      } else if (angle === 270 || angle === -90) {
        const t = beta;
        beta = gamma;
        gamma = -t;
      } else if (angle === 180) {
        beta = -beta;
        gamma = -gamma;
      }

      if (!calibrated) {
        restBeta = beta;
        calibrated = true;
        return;
      }

      tiltRef.current = {
        x: clamp(gamma / TILT_RANGE, -1, 1),
        y: clamp((beta - restBeta) / TILT_RANGE, -1, 1),
      };
    };

    window.addEventListener("deviceorientation", handler);

    return () => {
      window.removeEventListener("deviceorientation", handler);
      tiltRef.current = null;
    };
  }, [enabled, status]);

  const request = useCallback(async () => {
    const api = permissionApi();

    if (api?.requestPermission) {
      try {
        const result = await api.requestPermission();
        if (result === "granted") {
          window.localStorage.setItem(CONSENT_KEY, "granted");
          setStatus("granted");
        } else {
          window.localStorage.setItem(CONSENT_KEY, "denied");
          setStatus("denied");
        }
      } catch {
        setStatus("denied");
      }
    } else {
      setStatus("granted");
    }
  }, []);

  const dismiss = useCallback(() => {
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem(DISMISS_KEY, "1");
    }
    setStatus("dismissed");
  }, []);

  return { status, tiltRef, request, dismiss };
}

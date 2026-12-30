import { describe, expect, it } from "vitest";
import { parseDeviceMessage } from "../protocol";

// Komunikaty w dokładnie takim kształcie, jaki wysyła firmware asekurującego 2.1 (src/Messages.h)
describe("protokół BLE - podsumowania sesji (firmware 2.1)", () => {
    it("SES z licznikami zdarzeń i maks. wysokością", () => {
        const m = parseDeviceMessage("SES:0a1b2c3d:1767000000000:412500:8250:7:0:0:1460:5:1:1:0");
        expect(m.type).toBe("deviceSession");
        if (m.type !== "deviceSession") return;
        expect(m.session.maxHeightM).toBeCloseTo(14.6);
        expect(m.session.counts).toEqual({ clip: 5, fall: 1, block: 1, shortRope: 0 });
    });

    it("SES ze starszego firmware - bez liczników", () => {
        const m = parseDeviceMessage("SES:0a1b2c3d:0:1000:20:0:1:0");
        if (m.type !== "deviceSession") throw new Error(m.type);
        expect(m.session.startUnixMs).toBeNull();
        expect(m.session.maxHeightM).toBeNull();
        expect(m.session.counts).toBeNull();
    });

    it("SUM, EV, PRF, END", () => {
        const sum = parseDeviceMessage("SUM:0a1b2c3d:1767000000000:412500:1460:301200:3120:140500:-12:7:3:5:sim-2.1.0");
        if (sum.type !== "summary") throw new Error(sum.type);
        expect(sum.summary).toMatchObject({
            uid: "0a1b2c3d",
            durationMs: 412500,
            maxHeightTMs: 301200,
            maxForceN: 3120,
            events: 7,
            lostPercent: 3,
            interrupted: true,
            raw: false,
            simulated: true,
            firmware: "sim-2.1.0",
        });
        expect(sum.summary.maxHeightM).toBeCloseTo(14.6);
        expect(sum.summary.minHeightM).toBeCloseTo(-0.12);

        const ev = parseDeviceMessage("EV:0a1b2c3d:3:fall:140000:142300:820:3120:340:88:1");
        if (ev.type !== "eventParams") throw new Error(ev.type);
        expect(ev.event).toMatchObject({ nr: 3, label: "fall", tStartMs: 140000, tEndMs: 142300, peakForceN: 3120, sound: true });
        expect(ev.event.heightM).toBeCloseTo(8.2);
        expect(ev.event.fallDistanceM).toBeCloseTo(3.4);
        expect(ev.event.confidence).toBeCloseTo(0.88);

        // Brak barometru / tensometru = puste pola
        const noSensors = parseDeviceMessage("EV:0a1b2c3d:4:block:150000:170000:::::0");
        if (noSensors.type !== "eventParams") throw new Error(noSensors.type);
        expect(noSensors.event.heightM).toBeNull();
        expect(noSensors.event.peakForceN).toBeNull();

        const prf = parseDeviceMessage("PRF:0a1b2c3d:30:250,262,-5");
        if (prf.type !== "profile") throw new Error(prf.type);
        expect(prf.firstSecond).toBe(30);
        expect(prf.heightsM).toEqual([2.5, 2.62, -0.05]);

        expect(parseDeviceMessage("END:0a1b2c3d:7")).toEqual({ type: "end", uid: "0a1b2c3d", events: 7 });
        expect(parseDeviceMessage("END:0a1b2c3d")).toEqual({ type: "end", uid: "0a1b2c3d", events: null });
    });

    it("ACK:MODE i ACK:DEL", () => {
        expect(parseDeviceMessage("ACK:MODE:USER")).toEqual({ type: "ackMode", developer: false });
        expect(parseDeviceMessage("ACK:MODE:DEV")).toEqual({ type: "ackMode", developer: true });
        expect(parseDeviceMessage("ACK:DEL:0a1b2c3d")).toEqual({ type: "ackDel", uid: "0a1b2c3d" });
    });
});

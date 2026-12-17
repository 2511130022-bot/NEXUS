import { describe, expect, it } from "vitest";
import { nextNavIndex } from "../src";

describe("nextNavIndex", () => {
  it("avanza y retrocede con vuelta al otro extremo", () => {
    expect(nextNavIndex("ArrowRight", 0, 4)).toBe(1);
    expect(nextNavIndex("ArrowRight", 3, 4)).toBe(0);
    expect(nextNavIndex("ArrowLeft", 0, 4)).toBe(3);
    expect(nextNavIndex("ArrowLeft", 2, 4)).toBe(1);
    expect(nextNavIndex("ArrowDown", 1, 4)).toBe(2);
    expect(nextNavIndex("ArrowUp", 1, 4)).toBe(0);
  });
  it("Inicio y Fin saltan a los extremos", () => {
    expect(nextNavIndex("Home", 2, 4)).toBe(0);
    expect(nextNavIndex("End", 0, 4)).toBe(3);
  });
  it("ignora teclas no de navegación y listas vacías", () => {
    expect(nextNavIndex("Enter", 0, 4)).toBeNull();
    expect(nextNavIndex("a", 0, 4)).toBeNull();
    expect(nextNavIndex("ArrowRight", 0, 0)).toBeNull();
  });
  it("con un solo elemento se queda en él", () => {
    expect(nextNavIndex("ArrowRight", 0, 1)).toBe(0);
    expect(nextNavIndex("ArrowLeft", 0, 1)).toBe(0);
  });
});

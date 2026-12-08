import { z } from "zod";

const timeRange = z.object({
  start: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  end: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
}).refine(range => range.start < range.end);

export const BookingDefaultsSchema = z.object({
  timezone: z.string().min(1).max(80),
  preferredTimeRange: timeRange,
  timeOfDayRanges: z.object({
    morning: timeRange,
    afternoon: timeRange,
    evening: timeRange,
    night: timeRange,
  }),
  defaultSeatCategory: z.string().trim().min(1).max(40),
  cinemaSelection: z.enum(["nearest", "best_match"]),
  showSelection: z.enum(["best_match", "earliest"]),
  seatSelection: z.literal("adjacent"),
  allowAlternativeCinema: z.boolean(),
  allowAlternativeShowtime: z.boolean(),
  requireApprovalForAlternatives: z.boolean(),
  autoDismissSafePopups: z.boolean(),
  stopBeforePayment: z.literal(true),
  decisionWeights: z.object({
    timeMatch: z.number().min(0).max(1),
    locationMatch: z.number().min(0).max(1),
    priceMatch: z.number().min(0).max(1),
    availability: z.number().min(0).max(1),
  }).refine(weights => Math.abs(weights.timeMatch + weights.locationMatch + weights.priceMatch + weights.availability - 1) < 0.001),
});

export interface BookingDefaults {
  timezone: string;
  preferredTimeRange: { start: string; end: string };
  timeOfDayRanges: Record<"morning" | "afternoon" | "evening" | "night", { start: string; end: string }>;
  defaultSeatCategory: string;
  cinemaSelection: "nearest" | "best_match";
  showSelection: "best_match" | "earliest";
  seatSelection: "adjacent";
  allowAlternativeCinema: boolean;
  allowAlternativeShowtime: boolean;
  requireApprovalForAlternatives: boolean;
  autoDismissSafePopups: boolean;
  stopBeforePayment: true;
  decisionWeights: {
    timeMatch: number;
    locationMatch: number;
    priceMatch: number;
    availability: number;
  };
}

export const bookingDefaults: BookingDefaults = {
  timezone: "Asia/Kolkata",
  preferredTimeRange: { start: "17:00", end: "22:00" },
  timeOfDayRanges: {
    morning: { start: "06:00", end: "12:00" },
    afternoon: { start: "12:00", end: "17:00" },
    evening: { start: "17:00", end: "22:00" },
    night: { start: "20:00", end: "23:59" },
  },
  defaultSeatCategory: "Gold",
  cinemaSelection: "nearest",
  showSelection: "best_match",
  seatSelection: "adjacent",
  allowAlternativeCinema: true,
  allowAlternativeShowtime: true,
  requireApprovalForAlternatives: false,
  autoDismissSafePopups: false,
  stopBeforePayment: true,
  decisionWeights: {
    timeMatch: 0.35,
    locationMatch: 0.3,
    priceMatch: 0.25,
    availability: 0.1,
  },
};

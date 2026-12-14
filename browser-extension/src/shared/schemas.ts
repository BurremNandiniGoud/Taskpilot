import { z } from "zod";

const timeRangeSchema = z.object({
  start: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  end: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
}).strict();

export const BookingRequestSchema = z.object({
  movie: z.string().min(1).max(120).nullable(),
  city: z.string().min(1).max(80).nullable(),
  location: z.string().max(120).nullable(),
  cinema: z.string().max(120).nullable(),
  language: z.string().max(80).nullable(),
  format: z.string().max(40).nullable().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
    const date = new Date(`${value}T12:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }).nullable(),
  timeRange: timeRangeSchema.nullable(),
  ticketCount: z.number().int().min(1).max(10).nullable(),
  seatCategory: z.string().max(40).nullable(),
  maxTotal: z.number().positive().nullable(),
}).strict();

export const BookingDefaultsSchema = z.object({
  timezone: z.string().min(1).max(80),
  preferredTimeRange: timeRangeSchema,
  timeOfDayRanges: z.object({
    morning: timeRangeSchema,
    afternoon: timeRangeSchema,
    evening: timeRangeSchema,
    night: timeRangeSchema,
  }).strict(),
  defaultSeatCategory: z.string().trim().min(1).max(40),
  cinemaSelection: z.enum(["nearest", "best_match"]),
  showSelection: z.enum(["best_match", "earliest"]),
  seatPreference: z.literal("adjacent"),
  allowAlternativeCinema: z.boolean(),
  allowAlternativeShowtime: z.boolean(),
  requireApprovalForMaterialChanges: z.boolean(),
  stopBeforePayment: z.literal(true),
}).strict();

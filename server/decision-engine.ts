import { bookingDefaults } from "./booking-defaults.ts";
import type { TimeRange } from "./task-context.ts";

export interface ShowCandidate {
  id: number;
  controlName?: string;
  cinema: string;
  showtime: string;
  price: number;
  distanceKm?: number;
  available: boolean;
}

export interface ShowSelectionInput {
  candidates: ShowCandidate[];
  timeRange?: TimeRange;
  requestedCinema?: string;
  requestedLocation?: string;
  ticketCount: number;
  maxBudget?: number;
  explicitTime?: boolean;
  allowAlternativeCinema?: boolean;
  allowAlternativeShowtime?: boolean;
  requireApprovalForAlternatives?: boolean;
  showSelection?: "best_match" | "earliest";
  cinemaSelection?: "nearest" | "best_match";
}

export interface DecisionResult {
  selected?: ShowCandidate;
  alternatives: ShowCandidate[];
  requiresUserInput: boolean;
  reason: string;
}

type RankedCandidate = { candidate: ShowCandidate; score: number };
const TIE_THRESHOLD = 0.04;

function minutes(value: string) {
  const match = value.match(/^(\d{1,2}):(\d{2})$/);
  if (match) return Number(match[1]) * 60 + Number(match[2]);
  const twelveHour = value.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)$/i);
  if (!twelveHour) return undefined;
  let hour = Number(twelveHour[1]) % 12;
  if (twelveHour[3].toUpperCase() === "PM") hour += 12;
  return hour * 60 + Number(twelveHour[2] || 0);
}

function timeScore(candidate: ShowCandidate, range?: TimeRange) {
  if (!range) return 0.5;
  const showMinutes = minutes(candidate.showtime);
  const start = minutes(range.start);
  const end = minutes(range.end);
  if (showMinutes === undefined || start === undefined || end === undefined) return 0;
  if (showMinutes >= start && showMinutes <= end) return 1;
  const distance = Math.min(Math.abs(showMinutes - start), Math.abs(showMinutes - end));
  return Math.max(0, 1 - distance / 180);
}

function locationScore(
  candidate: ShowCandidate,
  requestedCinema?: string,
  requestedLocation?: string,
  cinemaSelection: "nearest" | "best_match" = "nearest",
) {
  if (requestedCinema) {
    if (candidate.cinema.toLowerCase() === requestedCinema.toLowerCase()) return 1;
    if (candidate.cinema.toLowerCase().includes(requestedCinema.toLowerCase())) return 0.75;
    return 0;
  }
  if (candidate.distanceKm !== undefined && Number.isFinite(candidate.distanceKm) && candidate.distanceKm >= 0) {
    const distanceScore = 1 / (1 + candidate.distanceKm);
    return cinemaSelection === "nearest" ? distanceScore : 0.5 + distanceScore / 2;
  }
  return requestedLocation ? 0 : 0.5;
}

export function selectShow(input: ShowSelectionInput): DecisionResult {
  const eligible = input.candidates.filter(candidate => {
    if (!candidate.available || !Number.isFinite(candidate.price) || candidate.price < 0) return false;
    if (candidate.distanceKm !== undefined && (!Number.isFinite(candidate.distanceKm) || candidate.distanceKm < 0)) return false;
    if (input.maxBudget !== undefined && candidate.price * input.ticketCount > input.maxBudget) return false;
    if (input.requestedCinema && input.allowAlternativeCinema === false &&
        candidate.cinema.toLowerCase() !== input.requestedCinema.toLowerCase()) return false;
    return true;
  });
  const withinRequestedTime = input.timeRange
    ? eligible.filter(candidate => timeScore(candidate, input.timeRange) === 1)
    : eligible;
  const outsideExplicitTime = input.explicitTime && input.timeRange && input.allowAlternativeShowtime !== false
    ? eligible.filter(candidate => timeScore(candidate, input.timeRange) !== 1)
    : [];
  const selectionPool = input.explicitTime ? withinRequestedTime : eligible;
  if (!selectionPool.length) {
    if (outsideExplicitTime.length) {
      return {
        alternatives: outsideExplicitTime,
        requiresUserInput: true,
        reason: "No show matches the requested time range; these available alternatives need your approval.",
      };
    }
    const available = input.candidates.filter(candidate => candidate.available);
    const overBudget = input.maxBudget !== undefined &&
      available.length > 0 &&
      available.every(candidate => candidate.price * input.ticketCount > input.maxBudget);
    const reason = !available.length
      ? "No available shows were found."
      : overBudget
        ? "No available show fits within the approved maximum budget."
        : input.explicitTime
          ? "No available show matches the explicitly requested time range."
          : "No available show matches the configured selection rules.";
    return { alternatives: [], requiresUserInput: true, reason };
  }

  const minPrice = Math.min(...selectionPool.map(candidate => candidate.price));
  const maxPrice = Math.max(...selectionPool.map(candidate => candidate.price));
  const ranked: RankedCandidate[] = selectionPool.map(candidate => {
    const priceScore = maxPrice === minPrice ? 1 : (maxPrice - candidate.price) / (maxPrice - minPrice);
    const weights = bookingDefaults.decisionWeights;
    const score =
      timeScore(candidate, input.timeRange) * weights.timeMatch +
      locationScore(candidate, input.requestedCinema, input.requestedLocation, input.cinemaSelection) * weights.locationMatch +
      priceScore * weights.priceMatch +
      weights.availability;
    return { candidate, score };
  }).sort((a, b) => {
    if (input.showSelection === "earliest") {
      const aTime = minutes(a.candidate.showtime);
      const bTime = minutes(b.candidate.showtime);
      if (aTime !== undefined && bTime !== undefined && aTime !== bTime) return aTime - bTime;
    }
    return b.score - a.score;
  });

  const best = ranked[0];
  const next = ranked[1];
  const requiresAlternativeApproval = input.requireApprovalForAlternatives === true &&
    ((input.requestedCinema && best.candidate.cinema.toLowerCase() !== input.requestedCinema.toLowerCase()) ||
      (input.explicitTime && timeScore(best.candidate, input.timeRange) !== 1));
  if (requiresAlternativeApproval) {
    return {
      alternatives: ranked.map(item => item.candidate),
      requiresUserInput: true,
      reason: "This show changes a requested preference and needs your approval.",
    };
  }
  if (next && Math.abs(best.score - next.score) <= TIE_THRESHOLD) {
    return {
      alternatives: ranked.map(item => item.candidate),
      requiresUserInput: true,
      reason: "The leading shows are similarly suitable; your preference is needed to choose between them.",
    };
  }

  return {
    selected: best.candidate,
    alternatives: ranked.slice(1).map(item => item.candidate),
    requiresUserInput: false,
    reason: `Selected ${best.candidate.cinema} at ${best.candidate.showtime}: it best matches the requested time and location while keeping the ticket price within budget.`,
  };
}

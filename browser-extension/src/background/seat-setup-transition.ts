import type { BrowserAction, PageSnapshot } from "../shared/types";
import {
  diagnoseSeatSetup,
  findSeatSetupContinueControl,
  getSeatCategoryAvailability,
  isSeatSetupPicker,
  selectedSeatCount,
  parseSeatLabel,
  getSeatCategoryState,
} from "../shared/seat-selection";
import { isBookMyShowSeatLayoutRoute } from "../shared/bookmyshow-route";

export interface SeatSetupTransitionDependencies {
  click(action: BrowserAction): Promise<void>;
  inspect(): Promise<PageSnapshot>;
  wait(milliseconds: number): Promise<void>;
}

export interface SeatSetupTransitionResult {
  snapshot: PageSnapshot;
  seatMapReady: boolean;
}

export function hasSeatButtons(snapshot:PageSnapshot, category:string) {
  return isBookMyShowSeatLayoutRoute(snapshot.url) &&
    !isSeatSetupPicker(snapshot.controls,category,snapshot.text) &&
    getSeatCategoryState(snapshot.controls,category)==="selected" &&
    snapshot.controls.some(c=>c.interactive && !c.disabled && c.availability==="available" && parseSeatLabel(c.name));
}

export function isSeatMapReadyAfterSetup(snapshot: PageSnapshot, category: string) {
  return isBookMyShowSeatLayoutRoute(snapshot.url) &&
    Boolean(snapshot.canvasGeometry?.regions.some(region =>
      region.layers.some(layer =>
        layer.intrinsicWidth > 0 &&
        layer.intrinsicHeight > 0 &&
        layer.rect.width > 0 &&
        layer.rect.height > 0,
      ),
    )) &&
    !isSeatSetupPicker(snapshot.controls, category, snapshot.text);
}

export async function clickSeatSetupContinueOnce(
  initial: PageSnapshot,
  category: string,
  requestedCount: number,
  dependencies: SeatSetupTransitionDependencies,
): Promise<SeatSetupTransitionResult> {
  const setup = diagnoseSeatSetup(initial.controls, category, initial.text);
  if (!setup.detected) {
    throw new Error("The BookMyShow ticket-quantity popup could not be verified.");
  }
  if (selectedSeatCount(initial) !== requestedCount) {
    throw new Error(`BookMyShow does not show the requested quantity of ${requestedCount}.`);
  }
  if (getSeatCategoryAvailability(initial.controls, category, initial.text) !== "available") {
    throw new Error(`BookMyShow does not confirm that ${category} is available.`);
  }
  const continueControl = findSeatSetupContinueControl(initial.controls);
  if (!continueControl) {
    throw new Error("The visible Select Seats control could not be verified.");
  }

  await dependencies.click({
    kind: "click",
    id: continueControl.id,
    expectedName: continueControl.name,
  });

  let snapshot = initial;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await dependencies.wait(350);
    snapshot = await dependencies.inspect();
    const seatMapReady = isSeatMapReadyAfterSetup(snapshot, category) || hasSeatButtons(snapshot,category);
    if (seatMapReady) return { snapshot, seatMapReady: true };
  }
  return { snapshot, seatMapReady: false };
}

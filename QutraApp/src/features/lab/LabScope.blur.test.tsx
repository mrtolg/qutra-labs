import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { AuthorizationScopeSchema, EngagementSchema } from "@/domain/lab";
import { Database, getDb, setDbForTesting } from "@/lib/db/database";
import { MemoryStorageAdapter } from "@/lib/db/storage";
import { LabScope } from "./labViews";

const T = 1_700_000_000_000;

const engagement = EngagementSchema.parse({
  id: "eng-1",
  title: "Home Lab",
  purpose: "training_lab",
  status: "active",
  scopeId: "sc-1",
  createdAt: T,
  updatedAt: T,
});

beforeEach(() => {
  setDbForTesting(new Database(new MemoryStorageAdapter()));
  getDb()
    .collection("authorizationScopes")
    .put(
      AuthorizationScopeSchema.parse({
        id: "sc-1",
        engagementId: "eng-1",
        allowedTargets: ["10.0.0.0/24"],
        excludedTargets: ["10.0.0.1"],
        authorizationRef: "ticket-1",
        testerAck: true,
        revision: 3,
        createdAt: T,
        updatedAt: T,
      }),
    );
});

afterEach(() => setDbForTesting(null));

describe("LabScope field blur", () => {
  it("does not bump revision when allowed targets did not change", () => {
    const scope = getDb().collection("authorizationScopes").get("sc-1")!;
    render(<LabScope engagement={engagement} scope={scope} targets={[]} />);

    fireEvent.blur(screen.getByLabelText("Allowed targets"));

    const next = getDb().collection("authorizationScopes").get("sc-1")!;
    expect(next.revision).toBe(3);
    expect(next.updatedAt).toBe(T);
  });

  it("does not bump revision when excluded targets did not change", () => {
    const scope = getDb().collection("authorizationScopes").get("sc-1")!;
    render(<LabScope engagement={engagement} scope={scope} targets={[]} />);

    fireEvent.blur(screen.getByLabelText("Excluded targets"));

    const next = getDb().collection("authorizationScopes").get("sc-1")!;
    expect(next.revision).toBe(3);
    expect(next.updatedAt).toBe(T);
  });

  it("bumps revision when allowed targets change", () => {
    const scope = getDb().collection("authorizationScopes").get("sc-1")!;
    render(<LabScope engagement={engagement} scope={scope} targets={[]} />);

    const field = screen.getByLabelText("Allowed targets");
    fireEvent.change(field, { target: { value: "10.0.0.0/24\n192.168.0.0/16" } });
    fireEvent.blur(field);

    const next = getDb().collection("authorizationScopes").get("sc-1")!;
    expect(next.revision).toBe(4);
    expect(next.allowedTargets).toEqual(["10.0.0.0/24", "192.168.0.0/16"]);
  });

  it("takes several targets on one line as several entries", () => {
    const scope = getDb().collection("authorizationScopes").get("sc-1")!;
    render(<LabScope engagement={engagement} scope={scope} targets={[]} />);

    const field = screen.getByLabelText("Excluded targets");
    fireEvent.change(field, { target: { value: "10.0.0.5, 10.0.0.6; db.example.com\n10.0.0.9" } });
    fireEvent.blur(field);

    expect(getDb().collection("authorizationScopes").get("sc-1")!.excludedTargets).toEqual([
      "10.0.0.5",
      "10.0.0.6",
      "db.example.com",
      "10.0.0.9",
    ]);
  });

  it("keeps an exclusion typed just before the view is left", () => {
    const scope = getDb().collection("authorizationScopes").get("sc-1")!;
    const view = render(<LabScope engagement={engagement} scope={scope} targets={[]} />);

    const field = screen.getByLabelText("Excluded targets");
    field.focus();
    fireEvent.change(field, { target: { value: "10.0.0.1\n10.0.0.77" } });
    // A shortcut or the Back button takes the view away with the focus in it.
    view.unmount();

    expect(getDb().collection("authorizationScopes").get("sc-1")!.excludedTargets).toEqual([
      "10.0.0.1",
      "10.0.0.77",
    ]);
  });
});

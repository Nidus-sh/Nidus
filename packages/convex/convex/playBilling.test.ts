import { describe, expect, it } from "vitest";
import {
  billingStatusFromPlay,
  decodePlayNotification,
  playProductId,
  playProductPlan,
  playSubscriptionIsLive,
  readPlaySubscription,
} from "@itam/shared";
import { fcmPayload } from "./lib/fcm";

describe("playBilling helpers", () => {
  it("maps Google Play subscription IDs to Nidus plans", () => {
    expect(playProductPlan(playProductId("starter", "month"))).toEqual({ plan: "starter", interval: "month" });
    expect(playProductPlan("sh.nidus.app.plan.team.year")).toEqual({ plan: "team", interval: "year" });
    expect(playProductPlan("plan_business_month")).toEqual({ plan: "business", interval: "month" });
    expect(playProductPlan("plan.enterprise.year")).toBeNull();
    expect(playProductPlan("other.product")).toBeNull();
  });

  it("maps Google Play states to live/billing status", () => {
    expect(playSubscriptionIsLive("SUBSCRIPTION_STATE_ACTIVE")).toBe(true);
    expect(playSubscriptionIsLive("SUBSCRIPTION_STATE_IN_GRACE_PERIOD")).toBe(true);
    expect(playSubscriptionIsLive("SUBSCRIPTION_STATE_ON_HOLD")).toBe(true);
    expect(playSubscriptionIsLive("SUBSCRIPTION_STATE_EXPIRED")).toBe(false);
    expect(billingStatusFromPlay("SUBSCRIPTION_STATE_ACTIVE")).toBe("active");
    expect(billingStatusFromPlay("SUBSCRIPTION_STATE_IN_GRACE_PERIOD")).toBe("past_due");
    expect(billingStatusFromPlay("SUBSCRIPTION_STATE_CANCELED")).toBe("canceled");
  });

  it("reads subscriptionsv2 snapshot and decodes RTDN base64 Pub/Sub payload", () => {
    const snapshot = readPlaySubscription(
      {
        subscriptionState: "SUBSCRIPTION_STATE_ACTIVE",
        acknowledgementState: "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED",
        externalAccountIdentifiers: { obfuscatedExternalAccountId: "ABCDEF-1234" },
        lineItems: [
          {
            productId: "plan.starter.year",
            expiryTime: "2027-11-27T00:00:00Z",
            autoRenewingPlan: { autoRenewEnabled: true },
          },
        ],
      },
      "tok_1234567890",
    );
    expect(snapshot).toEqual({
      purchaseToken: "tok_1234567890",
      productId: "plan.starter.year",
      subscriptionState: "SUBSCRIPTION_STATE_ACTIVE",
      accountToken: "abcdef-1234",
      expiresAt: Date.parse("2027-11-27T00:00:00Z"),
      autoRenew: true,
      acknowledged: true,
    });

    const rtdn = JSON.stringify({
      message: {
        data: btoa(JSON.stringify({ subscriptionNotification: { purchaseToken: "tok_1234567890", subscriptionId: "plan.starter.year" } })),
      },
    });
    expect(decodePlayNotification(rtdn)).toEqual({ purchaseToken: "tok_1234567890", subscriptionId: "plan.starter.year" });
  });

  it("builds FCM HTTP v1 payload with href and alerts channel", () => {
    const parsed = JSON.parse(
      fcmPayload("fcm-token-123", {
        title: "Low stock",
        body: "USB-C docks are below reorder point.",
        href: "/inventory/abc",
        notificationId: "n1",
      }),
    );
    expect(parsed.message.token).toBe("fcm-token-123");
    expect(parsed.message.data).toEqual({ notificationId: "n1", href: "/inventory/abc" });
    expect(parsed.message.android.notification.channel_id).toBe("alerts");
  });
});

import {registerPlugin} from '@capacitor/core';

export interface MyketPurchaseReceipt {
  success: true;
  sku: string;
  originalJson: string;
  signature: string;
  developerPayload: string;
}

export interface MyketInventoryResult {
  success: true;
  purchases: MyketPurchaseReceipt[];
}

/**
 * Reusable native Myket billing bridge.
 * This module deliberately does not credit coins or mutate the wallet.
 * The application backend must verify originalJson + signature and enforce
 * one-time delivery before a consumable purchase is consumed and credited.
 */
export interface MyketIapPlugin {
  initialize(): Promise<{success: boolean; state: string}>;
  queryInventory(options: {skus: string[]}): Promise<MyketInventoryResult>;
  purchase(options: {sku: string; developerPayload?: string}): Promise<MyketPurchaseReceipt>;
  consume(options: {sku: string}): Promise<{success: boolean; sku: string; consumed: boolean}>;
}

export const MyketIap = registerPlugin<MyketIapPlugin>('MyketIap');

import {registerPlugin} from '@capacitor/core';

export interface MyketPurchaseReceipt {
  success: true;
  sku: string;
  originalJson: string;
  signature: string;
  developerPayload: string;
}

export interface MyketSkuDetails {
  sku: string;
  price: string;
  title: string;
  description: string;
}

export interface MyketInventoryResult {
  success: true;
  purchases: MyketPurchaseReceipt[];
  skuDetails: MyketSkuDetails[];
}

/**
 * Native Myket billing bridge. It returns signed purchase evidence only.
 * The application backend must validate and credit a purchase idempotently
 * before the client consumes the purchased item.
 */
export interface MyketIapPlugin {
  initialize(): Promise<{success: boolean; state: string}>;
  queryInventory(options: {skus: string[]}): Promise<MyketInventoryResult>;
  purchase(options: {sku: string; developerPayload?: string}): Promise<MyketPurchaseReceipt>;
  consume(options: {sku: string}): Promise<{success: boolean; sku: string; consumed: boolean}>;
}

export const MyketIap = registerPlugin<MyketIapPlugin>('MyketIap');

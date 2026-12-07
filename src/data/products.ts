export interface ProductReview {
  id: string;
  author: string;
  country: string;
  rating: number;
  date: string;
  comment: string;
  verifiedPurchase: boolean;
}

export interface Product {
  id: string;
  name: string;
  brand: string;
  category:
    | 'Phones & Tablets'
    | 'Computers & Laptops'
    | 'Electronics & Audio'
    | 'Home Appliances'
    | 'Furniture'
    | 'Fashion & Shoes'
    | 'Beauty & Care'
    | 'Groceries'
    | 'Baby Products'
    | 'Sports & Fitness';
  basePriceUSD: number; // Base currency in USD, auto-converts across 54 currencies
  originalPriceUSD?: number;
  discountPercent?: number;
  rating: number;
  ratingCount: number;
  stockCount: number;
  images: string[];
  description: string;
  specifications: Record<string, string>;
  paymentOptions: {
    payNow: boolean;
    bnpl: boolean; // Buy Now, Pay Later eligible
    saveToBuy: boolean; // Save to Buy eligible
    osusu: boolean; // Osusu Group Purchasing eligible
  };
  saveToBuyMinDepositPercent: number; // e.g. 30%
  osusuDetails?: {
    recommendedGroupSizes: number[]; // e.g. [4, 6]
    frequency: 'weekly' | 'monthly';
  };
  isFeatured?: boolean;
  isPopular?: boolean;
}

export const PRODUCTS: Product[] = [];

export const PRODUCT_CATEGORIES = [
  'All Categories',
  'Phones & Tablets',
  'Computers & Laptops',
  'Electronics & Audio',
  'Home Appliances',
  'Furniture',
  'Fashion & Shoes',
  'Beauty & Care',
  'Baby Products',
] as const;

export const SAMPLE_REVIEWS: ProductReview[] = [];

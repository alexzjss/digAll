"use client";
import { supabase } from "./supabase";
import {
  addValue,
  inArea,
  labelOf,
  likedTexts as loadLikedTexts,
  loadCatalog as loadKeywordCatalog,
} from "@digall/core";

export {
  addValue,
  ACTIVE_TOPIC_KEY,
  inArea,
  labelOf,
  matchesKeyword,
  norm,
  search,
  suggest,
  valueOf,
  LIMITS,
  ONBOARDED_KEY,
  TRENDING_AREA,
  type Catalog,
  type Keyword,
} from "@digall/core";

export const loadCatalog = () => loadKeywordCatalog(supabase);
export const likedTexts = (userId: string, limit = 120) => loadLikedTexts(supabase, userId, limit);

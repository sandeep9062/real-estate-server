import asyncHandler from "express-async-handler";
import mongoose from "mongoose";
import Property from "../models/Property.js";
import Booking from "../models/Booking.js";
import User from "../models/User.js";
import Lead from "../models/Lead.js";
import VisitReview from "../models/VisitReview.js";

import axios from "axios";
import {
  buildPropertyFindQuery,
  transformPropertyCoordinates,
  escapeRegex,
} from "../utils/propertyFilter.js";

// pdf service URL from env or default

const PDF_SERVICE_URL =
  process.env.PDF_SERVICE_URL || "https://real-estate-pdf-service.onrender.com";

function parseMaybeJson(value) {
  if (value == null || value === "") return undefined;
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

// Mirrors the listingAvailability enum in backend/models/Property.js
const LISTING_AVAIL = [
  "Available",
  "Fresh",
  "Under offer",
  "Booked",
  "Sold",
  "Rented",
  "Review Required",
  "Non Available",
];
const OC_STATUS = ["Available", "Applied", "Not issued", "NA"];
const PROPERTY_STATUS = ["Active", "Sold", "Rented", "Inactive", "Review Required"];
const TENANT_PREFERENCES = [
  "Family",
  "Bachelors",
  "Any",
  "Working Professionals",
  "Students",
];

// Mirrors the postedBy enum in backend/models/Property.js.
// postedBy is derived from the listing user's role — clients cannot set it
// directly (admins use the dedicated admin endpoints for manual overrides).
const ROLE_TO_POSTED_BY = {
  agent: "Agent",
  landlord: "Owner",
  user: "Owner",
  builder: "Builder",
};

function resolvePostedByForUser(user) {
  const role = String(user?.role || "").toLowerCase();
  return ROLE_TO_POSTED_BY[role] || "Owner";
}

function parseOptionalNumber(v) {
  if (v === undefined || v === null || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function getUploadedImagesAndFloorPlans(req) {
  const f = req.files;
  if (!f) return { images: [], floorPlans: [] };
  if (Array.isArray(f)) {
    return { images: f.map((file) => file.path), floorPlans: [] };
  }
  const imgs = f.image || [];
  const fps = f.floorPlan || [];
  return {
    images: imgs.map((file) => file.path),
    floorPlans: fps.map((file) => file.path),
  };
}

function coerceBool(v) {
  if (v === true || v === "true") return true;
  if (v === false || v === "false") return false;
  return undefined;
}

/**
 * @desc    Generate and stream property brochure PDF
 * @route   GET /api/properties/:id/download-brochure
 * @access  Private (logged-in users only)
 */
export const getPropertyBrochure = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const property = await Property.findById(id).populate("user").lean();

  if (!property) {
    res.status(404);
    throw new Error("Property not found");
  }

  const propertyForPDF = {
    ...property,
    image: property.image?.slice(0, 5) || [],
  };

  // Use native fetch instead of axios — no arraybuffer conversion issues
  const response = await fetch(`${PDF_SERVICE_URL}/generate-brochure`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ property: propertyForPDF }),
    signal: AbortSignal.timeout(240000),
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error("PDF service error:", errorText);
    res.status(500);
    throw new Error("PDF service failed to generate brochure");
  }

  // Get raw binary as ArrayBuffer then convert to Buffer — no corruption
  const arrayBuffer = await response.arrayBuffer();
  const pdfBuffer = Buffer.from(arrayBuffer);

  // Verify it's actually a PDF
  const header = pdfBuffer.slice(0, 5).toString();
  console.log("PDF header:", header); // Should print %PDF-
  if (!header.startsWith("%PDF")) {
    res.status(500);
    throw new Error("Received invalid PDF from service");
  }

  res.set({
    "Content-Type": "application/pdf",
    "Content-Disposition": `attachment; filename="Brochure-${id}.pdf"`,
    "Content-Length": pdfBuffer.length,
    "Cache-Control": "no-cache",
  });

  res.send(pdfBuffer);
});

// @desc    Create a property
// @route   POST /api/properties
// @access  Private
// Best-effort ISR revalidation. `POST /api/revalidate` is the only place where
// the server-only `revalidatePath`/`revalidateTag` can run — they cannot
// execute inside this Express process. The backend calls this after a
// property create/update/delete, which then revalidates the Next.js app's
// property pages, the sitemap, and the "properties" ISR tag. Never blocks
// the admin response.
function revalidateProperty({ action, slug }) {
  const nextJsAppUrl =
    process.env.NEXTJS_APP_URL ||
    process.env.NEXT_PUBLIC_URL ||
    "https://www.propertybulbul.com";
  // Fire-and-forget; never throws into the request handler.
  fetch(`${nextJsAppUrl}/api/revalidate`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-admin-secret": process.env.ADMIN_REVALIDATE_SECRET || "",
    },
    body: JSON.stringify({ type: "property", action, slug }),
  })
    .then((res) => {
      if (!res.ok) {
        console.warn(
          `Property revalidation failed: ${res.status} ${res.statusText} for ${action} "${slug}" (check ADMIN_REVALIDATE_SECRET on the Next.js app)`,
        );
      }
    })
    .catch((err) => {
    console.warn("Property revalidation failed:", err?.message || err);
  });
}

const createProperty = asyncHandler(async (req, res) => {
  const {
    title,
    description,
    deal,
    type,
    propertyCategory,
    area,
    availability,
    furnishing,
    facing,
    price,
    location: rawLocation,
    commercialPropertyTypes,
    investmentOptions,
    facilities,
    listingAvailability,
    virtualTourUrl,
    floorPlanImages: rawFloorPlans,
    nearbyPlaces: rawNearby,
    reraNumber,
    maintenanceCharge,
    securityDeposit,
    lockInMonths,
    noticePeriodDays,
    leaseTermMonths,
    rentEscalationPercent,
    allowsSubletting,
    maxPersonsSharing,
    petsAllowed,
    tenantPreference,
    amenities: rawAmenities,
    houseRules: rawHouseRules,
    ocStatus,
    ageOfProperty,
    pricePerSqft,
    negotiable: rawNegotiable,
    videoUrl,
    constructionStatus,
  } = req.body;

  const images = getUploadedImagesAndFloorPlans(req).images;

  const location =
    typeof rawLocation === "string" ? JSON.parse(rawLocation) : rawLocation;

  if (location && location.coordinates && location.coordinates.lat) {
    location.coordinates = {
      type: "Point",
      coordinates: [location.coordinates.lng, location.coordinates.lat],
    };
  }

  const uploadedFloorPlans = getUploadedImagesAndFloorPlans(req).floorPlans;
  const floorPlanParsed = parseMaybeJson(rawFloorPlans);
  const floorPlanFromBody = Array.isArray(floorPlanParsed)
    ? floorPlanParsed.filter((x) => typeof x === "string")
    : [];
  const floorPlanImages = [...floorPlanFromBody, ...uploadedFloorPlans];
  const nearbyParsed = parseMaybeJson(rawNearby);
  const amenitiesParsed = parseMaybeJson(rawAmenities);
  const amenities = Array.isArray(amenitiesParsed)
    ? amenitiesParsed.filter((x) => typeof x === "string")
    : undefined;
  const houseRulesParsed = parseMaybeJson(rawHouseRules);
  const houseRules =
    houseRulesParsed && typeof houseRulesParsed === "object" && !Array.isArray(houseRulesParsed)
      ? houseRulesParsed
      : undefined;
  const negotiableVal = coerceBool(rawNegotiable);
  const allowsSublettingVal = coerceBool(allowsSubletting);
  const petsAllowedVal = coerceBool(petsAllowed);

  const property = new Property({
    title,
    description,
    deal,
    type,
    propertyCategory,
    area: typeof area === "string" ? JSON.parse(area) : area,
    availability,
    furnishing,
    facing,
    price,
    // postedBy is derived from the authenticated user's role, not the request
    // body — prevents spoofing "Agent listed" / "Owner listed" tags.
    postedBy: resolvePostedByForUser(req.user),
    location,
    commercialPropertyTypes,
    investmentOptions,
    image: images,
    facilities:
      typeof facilities === "string" ? JSON.parse(facilities) : facilities,
    user: req.user._id,
    listingAvailability:
      listingAvailability && LISTING_AVAIL.includes(listingAvailability)
        ? listingAvailability
        : "Available",
    virtualTourUrl: virtualTourUrl || undefined,
    floorPlanImages,
    nearbyPlaces:
      nearbyParsed && typeof nearbyParsed === "object"
        ? nearbyParsed
        : undefined,
    reraNumber:
      reraNumber != null && String(reraNumber).trim()
        ? String(reraNumber).trim()
        : undefined,
    lockInMonths: parseOptionalNumber(lockInMonths),
    securityDeposit: parseOptionalNumber(securityDeposit),
    noticePeriodDays: parseOptionalNumber(noticePeriodDays),
    leaseTermMonths: parseOptionalNumber(leaseTermMonths),
    rentEscalationPercent: parseOptionalNumber(rentEscalationPercent),
    allowsSubletting: allowsSublettingVal ?? false,
    // Person count is only stored when subletting/room-sharing is allowed.
    maxPersonsSharing:
      allowsSublettingVal === true
        ? parseOptionalNumber(maxPersonsSharing)
        : undefined,
    petsAllowed: petsAllowedVal ?? false,
    tenantPreference:
      tenantPreference && TENANT_PREFERENCES.includes(String(tenantPreference))
        ? String(tenantPreference)
        : undefined,
    amenities,
    houseRules,
    ocStatus:
      ocStatus && OC_STATUS.includes(String(ocStatus))
        ? String(ocStatus)
        : undefined,
    ageOfProperty: parseOptionalNumber(ageOfProperty),
    pricePerSqft: parseOptionalNumber(pricePerSqft),
    negotiable: negotiableVal !== undefined ? negotiableVal : true,
    videoUrl:
      videoUrl != null && String(videoUrl).trim()
        ? String(videoUrl).trim()
        : undefined,
    constructionStatus:
      typeof constructionStatus === "string"
        ? JSON.parse(constructionStatus)
        : constructionStatus,
  });

  if (req.body.slug) {
    property.slug = req.body.slug;
  }

  const createdProperty = await property.save();
  // Best-effort: tell the Next.js app to revalidate the new property and sitemap.
  revalidateProperty({ action: "create", slug: createdProperty.slug });

  try {
    await User.findByIdAndUpdate(
      req.user._id,
      { $addToSet: { ownedProperties: createdProperty._id } },
      { new: true },
    );
  } catch (e) {
    console.error("Failed to update ownedProperties for user", e);
  }

  res.status(201).json(createdProperty);
});

// @desc    Geo-proximity listings for programmatic SEO landmark pages.
//          Runs ONE $geoNear aggregation per request against the 2dsphere
//          index on location.coordinates. Excludes documents whose
//          coordinates are [0, 0] — that is the schema default for unset
//          coordinates and a real point (Gulf of Guinea), not missing data;
//          without this filter it silently pollutes proximity results.
// @route   GET /api/properties/seo/geo-listings?lat&lng&km&deal&propertyCategory&priceMax&limit
// @access  Public
const getSeoGeoListings = asyncHandler(async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  const km = Math.min(Number(req.query.km) || 0, 50); // hard cap: 50 km

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    km <= 0 ||
    Math.abs(lat) > 90 ||
    Math.abs(lng) > 180
  ) {
    res.status(400);
    throw new Error(
      "lat and lng (valid degrees) and km (0 < km <= 50) are required",
    );
  }

  const query = {
    isActive: true,
    deletedAt: null,
    "location.coordinates.coordinates": { $ne: [0, 0] },
  };
  if (req.query.deal) query.deal = req.query.deal;
  if (req.query.propertyCategory) {
    query.propertyCategory = req.query.propertyCategory;
  }
  if (req.query.priceMax) {
    query.price = { $lte: Number(req.query.priceMax) };
  }

  const limit = Math.min(Number(req.query.limit) || 500, 1000);

  const docs = await Property.aggregate([
    {
      $geoNear: {
        near: { type: "Point", coordinates: [lng, lat] },
        distanceField: "distanceMeters",
        maxDistance: km * 1000, // meters
        query,
        spherical: true,
      },
    },
    // NOTE: the `limit` option inside $geoNear was removed in modern MongoDB
    // servers ("$geoNear no longer supports the 'limit' parameter. Use a
    // $limit stage instead."), which made this whole endpoint 500 — and with
    // it every landmark SEO page and landmark quick link. $geoNear already
    // returns nearest-first, so a following $limit stage keeps the `limit`
    // closest matches.
    { $limit: limit },
    { $project: { distanceMeters: 0 } },
  ]);

  res.json({ success: true, count: docs.length, data: docs });
});

// @desc    Get all properties (paginated) — with advanced NL-search support
// @route   GET /api/properties
// @access  Public
const getProperties = asyncHandler(async (req, res) => {
  let query = buildPropertyFindQuery(req.query);

  // ── maxPrice / minPrice params (from natural-language search) ──
  if (req.query.maxPrice || req.query.priceMax) {
    const maxVal = req.query.maxPrice || req.query.priceMax;
    query.price = { ...(query.price || {}), $lte: Number(maxVal) };
  }
  if (req.query.minPrice || req.query.priceMin) {
    const minVal = req.query.minPrice || req.query.priceMin;
    query.price = { ...(query.price || {}), $gte: Number(minVal) };
  }

  // Enforce security: base active status (allow admin to see inactive via includeInactive param)
  if (
    req.user &&
    req.user.role === "admin" &&
    req.query.includeInactive === "true"
  ) {
    // Admin can see both active and inactive properties
  } else {
    query.isActive = true;
  }
  query.deletedAt = null;

  // Pagination: default page=1, limit=20, max limit=1000 for admin, 100 for public
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const maxLimit = req.user && req.user.role === "admin" ? 1000 : 100;
  const limit = Math.min(parseInt(req.query.limit, 10) || 20, maxLimit);
  const skip = (page - 1) * limit;

  // ── Debug logging ──
  console.log("DEBUGGER - FINAL MONGO QUERY:", JSON.stringify(query, null, 2));

  // ── Run the query ──
  // NOTE: There used to be a "graceful fallback" here that rebuilt a looser
  // query when the exact one returned 0 results. That behaviour was harmful —
  // it dropped/softened the user's filters (e.g. a bedrooms=9 search with no
  // matches would suddenly return ALL rent listings) and turned multi-token
  // text searches into single-token ORs that matched huge swathes of
  // irrelevant properties. Filters now stay strict; 0 results means 0 results.
  const total = await Property.countDocuments(query);
  const properties = await Property.find(query)
    .populate("user", "name email phone role")
    .sort({ isFeatured: -1, createdAt: -1 })
    .skip(skip)
    .limit(limit)
    .lean();

  const data = properties.map((property) =>
    transformPropertyCoordinates(property),
  );

  const totalPages = Math.ceil(total / limit);

  res.json({
    success: true,
    count: data.length,
    total,
    pagination: {
      currentPage: page,
      totalPages,
      hasNextPage: page < totalPages,
    },
    data,
  });
});

// @desc    Get all property slugs for sitemap
// @route   GET /api/properties/sitemap-data
// @access  Public
const getPropertiesForSitemap = asyncHandler(async (req, res) => {
  const properties = await Property.find({}, "slug updatedAt")
    .sort({ updatedAt: -1 })
    .lean();

  res.json({
    success: true,
    count: properties.length,
    data: properties,
  });
});

const getCompareProperties = asyncHandler(async (req, res) => {
  const raw = req.query.ids;
  if (!raw) {
    return res.status(400).json({ message: "ids query required" });
  }
  const ids = String(raw)
    .split(",")
    .map((s) => s.trim())
    .filter((id) => mongoose.Types.ObjectId.isValid(id))
    .slice(0, 5);

  if (!ids.length) {
    return res.status(400).json({ message: "No valid ids" });
  }

  const properties = await Property.find({
    _id: { $in: ids },
    isActive: true,
    deletedAt: null,
  }).populate("user", "name email phone role");

  const map = new Map(
    properties.map((p) => [
      p._id.toString(),
      transformPropertyCoordinates(p.toObject()),
    ]),
  );
  const ordered = ids.map((id) => map.get(id)).filter(Boolean);
  res.json(ordered);
});

const getSimilarProperties = asyncHandler(async (req, res) => {
  const propertyId = req.query.propertyId;
  const limit = Math.min(Number(req.query.limit) || 8, 20);

  if (!propertyId || !mongoose.Types.ObjectId.isValid(propertyId)) {
    return res.status(400).json({ message: "propertyId required" });
  }

  const property = await Property.findOne({
    _id: propertyId,
    isActive: true,
    deletedAt: null,
  }).lean();

  if (!property) {
    res.status(404);
    throw new Error("Property not found");
  }

  const city = property.location?.city;
  const bedrooms = property.facilities?.bedrooms;
  const price = property.price || 0;
  const low = Math.max(0, Math.floor(price * 0.85));
  const high = Math.ceil(price * 1.15);

  const query = {
    isActive: true,
    deletedAt: null,
    _id: { $ne: property._id },
    price: { $gte: low, $lte: high },
  };

  if (city) {
    query["location.city"] = {
      $regex: `^${escapeRegex(city)}$`,
      $options: "i",
    };
  }
  if (bedrooms != null && Number(bedrooms) > 0) {
    query["facilities.bedrooms"] = Number(bedrooms);
  }

  const list = await Property.find(query)
    .populate("user", "name email phone role")
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();

  const transformed = list.map((p) => transformPropertyCoordinates({ ...p }));
  res.json(transformed);
});

const recordPropertyView = asyncHandler(async (req, res) => {
  if (!req.user) {
    return res.status(204).send();
  }

  const id = req.params.id;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ message: "Invalid property id" });
  }

  const exists = await Property.exists({
    _id: id,
    isActive: true,
    deletedAt: null,
  });
  if (!exists) {
    return res.status(404).json({ message: "Property not found" });
  }

  await User.findByIdAndUpdate(req.user._id, {
    $pull: { recentlyViewedProperties: id },
  });
  await User.findByIdAndUpdate(req.user._id, {
    $push: {
      recentlyViewedProperties: {
        $each: [id],
        $position: 0,
        $slice: 30,
      },
    },
  });

  res.json({ success: true });
});

// @desc    Get single property by slug
// @route   GET /api/properties/slug/:slug
// @access  Public
const getPropertyBySlug = asyncHandler(async (req, res) => {
  const property = await Property.findOne({
    slug: req.params.slug,
    isActive: true,
    deletedAt: null,
  }).populate("user", "name email phone role");

  if (property) {
    const propertyObj = transformPropertyCoordinates(property.toObject());
    res.json(propertyObj);
  } else {
    res.status(404);
    throw new Error("Property not found");
  }
});

// @desc    Get single property (by id or slug)
// @route   GET /api/properties/:id
// @access  Public
const getPropertyById = asyncHandler(async (req, res) => {
  const { id } = req.params;

  // Try to find by slug first (if it's not a valid ObjectId)
  if (id && !mongoose.Types.ObjectId.isValid(id)) {
    const property = await Property.findOne({
      slug: id,
      isActive: true,
      deletedAt: null,
    }).populate("user", "name email phone role");

    if (property) {
      const propertyObj = transformPropertyCoordinates(property.toObject());
      return res.json(propertyObj);
    }
    return res.status(404).json({ message: "Property not found" });
  }

  const property = await Property.findOne({
    _id: id,
    isActive: true,
    deletedAt: null,
  }).populate("user", "name email phone role");

  if (property) {
    const propertyObj = transformPropertyCoordinates(property.toObject());
    res.json(propertyObj);
  } else {
    // Fallback: try slug lookup
    const slugProperty = await Property.findOne({
      slug: id,
      isActive: true,
      deletedAt: null,
    }).populate("user", "name email phone role");

    if (slugProperty) {
      const propertyObj = transformPropertyCoordinates(slugProperty.toObject());
      return res.json(propertyObj);
    }

    res.status(404);
    throw new Error("Property not found");
  }
});

// @desc    Update a property
// @route   PUT /api/properties/:id
// @access  Private
const updateProperty = asyncHandler(async (req, res) => {
  const property = await Property.findById(req.params.id);

  if (!property) {
    res.status(404);
    throw new Error("Property not found");
  }

  const isAdmin = req.user.role === "admin";
  const isOwner = property.user.toString() === req.user._id.toString();
  if (!isOwner && !isAdmin) {
    return res.status(403).json({
      success: false,
      message: "Access denied. You don't own this property.",
      code: "FORBIDDEN",
    });
  }

  const {
    title,
    description,
    deal,
    type,
    propertyCategory,
    area,
    availability,
    furnishing,
    facing,
    price,
    location: rawLocation,
    commercialPropertyTypes,
    investmentOptions,
    facilities,
    existingImages,
    isActive,
    status,
    listingAvailability,
    virtualTourUrl,
    floorPlanImages: rawFloorPlans,
    nearbyPlaces: rawNearby,
    bulbulVerified,
    ownerVerified,
    visitVerified,
    isFeatured,
    isVerified,
    reraNumber: bodyReraNumber,
    maintenanceCharge,
    securityDeposit,
    lockInMonths,
    noticePeriodDays,
    leaseTermMonths,
    rentEscalationPercent,
    allowsSubletting,
    maxPersonsSharing,
    petsAllowed,
    tenantPreference,
    amenities: rawAmenities,
    houseRules: rawHouseRules,
    ocStatus,
    ageOfProperty,
    pricePerSqft,
    negotiable: rawNegotiable,
    videoUrl,
    constructionStatus: rawConstructionStatus,
  } = req.body;

  const { images: newImages, floorPlans: newFloorPlans } =
    getUploadedImagesAndFloorPlans(req);
  const images = existingImages
    ? [...JSON.parse(existingImages), ...newImages]
    : property.image;

  property.title = title || property.title;
  property.slug = req.body.slug || property.slug;
  property.description = description || property.description;
  property.deal = deal || property.deal;
  property.type = type || property.type;
  property.propertyCategory = propertyCategory || property.propertyCategory;
  property.area =
    (typeof area === "string" ? JSON.parse(area) : area) || property.area;
  property.availability = availability || property.availability;
  property.furnishing = furnishing || property.furnishing;
  property.facing = facing || property.facing;
  property.price = price || property.price;
  // postedBy is re-derived from the authenticated user's role on every update —
  // it is never taken from the request body.
  property.postedBy = resolvePostedByForUser(req.user);

  const location =
    (typeof rawLocation === "string" ? JSON.parse(rawLocation) : rawLocation) ||
    property.location;
  if (location && location.coordinates && location.coordinates.lat) {
    location.coordinates = {
      type: "Point",
      coordinates: [location.coordinates.lng, location.coordinates.lat],
    };
  }
  property.location = location;

  property.commercialPropertyTypes =
    commercialPropertyTypes || property.commercialPropertyTypes;
  property.investmentOptions = investmentOptions || property.investmentOptions;
  property.facilities =
    (typeof facilities === "string" ? JSON.parse(facilities) : facilities) ||
    property.facilities;
  property.image = images;
  property.isActive = isActive === undefined ? property.isActive : isActive;

  // Lifecycle status update — keeps the isActive flag in sync so listing
  // visibility matches the selected status (only "Active" stays live).
  if (status && PROPERTY_STATUS.includes(status)) {
    property.status = status;
    property.isActive = status === "Active";
  }

  if (listingAvailability && LISTING_AVAIL.includes(listingAvailability)) {
    property.listingAvailability = listingAvailability;
  }
  if (virtualTourUrl !== undefined) {
    property.virtualTourUrl = virtualTourUrl || "";
  }
  const fpParsed = parseMaybeJson(rawFloorPlans);
  if (Array.isArray(fpParsed)) {
    property.floorPlanImages = [
      ...fpParsed.filter((x) => typeof x === "string"),
      ...newFloorPlans,
    ];
  } else if (newFloorPlans.length > 0) {
    property.floorPlanImages = [
      ...(property.floorPlanImages || []).filter((x) => typeof x === "string"),
      ...newFloorPlans,
    ];
  }
  const npParsed = parseMaybeJson(rawNearby);
  if (npParsed && typeof npParsed === "object") {
    property.nearbyPlaces = npParsed;
  }

  if (bodyReraNumber !== undefined) {
    property.reraNumber = bodyReraNumber ? String(bodyReraNumber).trim() : "";
  }

  if (isAdmin) {
    const bb = coerceBool(bulbulVerified);
    if (bb !== undefined) property.bulbulVerified = bb;
    const ob = coerceBool(ownerVerified);
    if (ob !== undefined) property.ownerVerified = ob;
    const vb = coerceBool(visitVerified);
    if (vb !== undefined) property.visitVerified = vb;
    const fv = coerceBool(isFeatured);
    if (fv !== undefined) property.isFeatured = fv;
    const iv = coerceBool(isVerified);
    if (iv !== undefined) property.isVerified = iv;
  }

  if (maintenanceCharge !== undefined && maintenanceCharge !== "") {
    const m = parseOptionalNumber(maintenanceCharge);
    if (m !== undefined) property.maintenanceCharge = m;
  }
  if (securityDeposit !== undefined && securityDeposit !== "") {
    const s = parseOptionalNumber(securityDeposit);
    if (s !== undefined) property.securityDeposit = s;
  }
  if (lockInMonths !== undefined && lockInMonths !== "") {
    const l = parseOptionalNumber(lockInMonths);
    if (l !== undefined) property.lockInMonths = l;
  }
  if (noticePeriodDays !== undefined && noticePeriodDays !== "") {
    const n = parseOptionalNumber(noticePeriodDays);
    if (n !== undefined) property.noticePeriodDays = n;
  }
  if (leaseTermMonths !== undefined && leaseTermMonths !== "") {
    const l = parseOptionalNumber(leaseTermMonths);
    if (l !== undefined) property.leaseTermMonths = l;
  }
  if (rentEscalationPercent !== undefined && rentEscalationPercent !== "") {
    const e = parseOptionalNumber(rentEscalationPercent);
    if (e !== undefined) property.rentEscalationPercent = e;
  }
  if (allowsSubletting !== undefined && allowsSubletting !== "") {
    const sublet = coerceBool(allowsSubletting);
    if (sublet !== undefined) {
      property.allowsSubletting = sublet;
      // Un-checking the box clears any stored sharing capacity.
      if (!sublet) property.maxPersonsSharing = undefined;
    }
  }
  if (maxPersonsSharing !== undefined && maxPersonsSharing !== "") {
    const mp = parseOptionalNumber(maxPersonsSharing);
    if (mp !== undefined && property.allowsSubletting) {
      property.maxPersonsSharing = mp;
    }
  }
  if (petsAllowed !== undefined && petsAllowed !== "") {
    const pets = coerceBool(petsAllowed);
    if (pets !== undefined) property.petsAllowed = pets;
  }
  if (tenantPreference !== undefined && tenantPreference !== "" && tenantPreference !== "undefined") {
    property.tenantPreference =
      tenantPreference && TENANT_PREFERENCES.includes(String(tenantPreference))
        ? String(tenantPreference)
        : undefined;
  }
  if (ageOfProperty !== undefined && ageOfProperty !== "") {
    const a = parseOptionalNumber(ageOfProperty);
    if (a !== undefined) property.ageOfProperty = a;
  }
  if (pricePerSqft !== undefined && pricePerSqft !== "") {
    const p = parseOptionalNumber(pricePerSqft);
    if (p !== undefined) property.pricePerSqft = p;
  }
  if (rawNegotiable !== undefined && rawNegotiable !== "") {
    const neg = coerceBool(rawNegotiable);
    if (neg !== undefined) property.negotiable = neg;
  }
  if (ocStatus !== undefined) {
    property.ocStatus =
      ocStatus && OC_STATUS.includes(String(ocStatus))
        ? String(ocStatus)
        : undefined;
  }
  if (rawAmenities !== undefined) {
    const am = parseMaybeJson(rawAmenities);
    property.amenities = Array.isArray(am)
      ? am.filter((x) => typeof x === "string")
      : property.amenities;
  }
  if (rawHouseRules !== undefined) {
    const hr = parseMaybeJson(rawHouseRules);
    // Object shape is validated by the schema enums; applicability (Rent +
    // allowsSubletting only) is enforced by the pre("validate") hook.
    property.houseRules =
      hr && typeof hr === "object" && !Array.isArray(hr) ? hr : undefined;
  }
  if (videoUrl !== undefined) {
    property.videoUrl = videoUrl ? String(videoUrl).trim() : "";
  }

  if (rawConstructionStatus !== undefined) {
    property.constructionStatus =
      typeof rawConstructionStatus === "string"
        ? JSON.parse(rawConstructionStatus)
        : rawConstructionStatus;
  }

  const updatedProperty = await property.save();
  // Best-effort: tell the Next.js app to revalidate the updated property and sitemap.
  revalidateProperty({ action: "update", slug: updatedProperty.slug });
  res.json(updatedProperty);
});

// @desc    Delete a property + cleanup favorites + cleanup bookings
// @route   DELETE /api/properties/:id
// @access  Private (Admin or Owner)

const deleteProperty = asyncHandler(async (req, res) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const property = await Property.findById(req.params.id).session(session);

    if (!property) {
      res.status(404);
      throw new Error("Property not found");
    }

    //const isOwner = property.user.toString() === req.user._id.toString();
    const isAdmin = req.user.role === "admin";

    if (!isAdmin) {
      res.status(403);
      throw new Error("Not authorized to delete this property");
    }

    // 1️⃣ Remove property from ALL users' favorites
    await User.updateMany(
      { favProperties: property._id },
      { $pull: { favProperties: property._id } },
      { session },
    );

    // 2️⃣ Find & delete all bookings related to this property
    const bookings = await Booking.find(
      { property: property._id },
      { _id: 1 },
    ).session(session);

    const bookingIds = bookings.map((b) => b._id);

    await Booking.deleteMany({ property: property._id }, { session });

    await VisitReview.deleteMany({ property: property._id }, { session });

    // 3️⃣ Remove deleted bookings from users' bookedVisits
    if (bookingIds.length) {
      await User.updateMany(
        { bookedVisits: { $in: bookingIds } },
        { $pull: { bookedVisits: { $in: bookingIds } } },
        { session },
      );
    }

    // 4️⃣ Remove property from owner's ownedProperties
    await User.findByIdAndUpdate(
      property.user,
      { $pull: { ownedProperties: property._id } },
      { session },
    );

    // 5️⃣ Permanently delete the property
    await Property.findByIdAndDelete(property._id).session(session);

    await session.commitTransaction();
    session.endSession();

    // Best-effort: tell the Next.js app to revalidate the deleted property and sitemap.
    // Only fires after the transaction commits successfully.
    revalidateProperty({ action: "delete", slug: property.slug });

    res.json({
      success: true,
      message: "Property permanently deleted",
    });
  } catch (error) {
    await session.abortTransaction();
    session.endSession();
    throw error;
  }
});

// @desc    Get properties owned by authenticated user
// @route   GET /api/properties/owned
// @access  Private
const getOwnedProperties = asyncHandler(async (req, res) => {
  const properties = await Property.find({
    user: req.user._id,
    deletedAt: null,
  })
    .populate("user", "name email phone role")
    .sort({ createdAt: -1 });
  res.json(properties);
});

// @desc    Create a WhatsApp lead for brochure request
// @route   POST /api/properties/:id/whatsapp-lead
// @access  Private
const createWhatsAppLead = asyncHandler(async (req, res) => {
  const { userName, userPhone } = req.body;
  const propertyId = req.params.id;

  // Validate required fields
  if (!userName || !userPhone) {
    return res.status(400).json({
      success: false,
      message: "Name and phone number are required",
    });
  }

  // Validate phone number format (10 digits)
  if (!/^\d{10}$/.test(userPhone)) {
    return res.status(400).json({
      success: false,
      message: "Please enter a valid 10-digit phone number",
    });
  }

  // Check if property exists and is active
  const property = await Property.findById(propertyId);
  if (!property || !property.isActive || property.deletedAt) {
    return res.status(404).json({
      success: false,
      message: "Property not found or no longer available",
    });
  }

  // Get broker information (property owner)
  const broker = await User.findById(property.user);
  if (!broker) {
    return res.status(404).json({
      success: false,
      message: "Broker information not found",
    });
  }

  // Generate brochure URL
  const brochureUrl = `${process.env.FRONTEND_URL || "http://localhost:3000"}/api/properties/${propertyId}/download-brochure`;

  // Create lead record
  const lead = new Lead({
    propertyId,
    brokerId: property.user,
    userName,
    userPhone,
    type: "BROCHURE_REQUEST",
    status: "PENDING",
    brochureUrl,
    source: "WHATSAPP",
    notes: `Lead generated via WhatsApp sharing for property: ${property.title}`,
  });

  const createdLead = await lead.save();

  // Log the lead creation for now (can be extended to send notifications)
  console.log(
    `New WhatsApp lead created: ${userName} for property ${property.title} (${propertyId})`,
  );

  // Return success response with brochure URL
  res.status(201).json({
    success: true,
    message: "Lead created successfully. Opening WhatsApp chat with broker...",
    data: {
      leadId: createdLead._id,
      brochureUrl,
      brokerPhone: broker.contactNumber?.[0] || broker.phone,
      brokerName: broker.name,
    },
  });
});

// @desc    Get hero section real-time stats (properties, projects, cities)
// @route   GET /api/properties/stats/hero
// @access  Public
const getHeroStats = asyncHandler(async (req, res) => {
  const [propertyCount, rawCities, projectCount] = await Promise.all([
    Property.countDocuments({
      deletedAt: null,
      isActive: { $ne: false },
    }),
    Property.distinct("location.city", {
      "location.city": { $exists: true, $ne: "" },
      deletedAt: null,
      isActive: { $ne: false },
    }),
    import("../models/Project.js")
      .then((mod) => mod.default.countDocuments())
      .catch(() => 0),
  ]);

  // Normalize city names — trim whitespace, lowercase, then count unique
  const TRICITY_CITIES = [
    "chandigarh",
    "mohali",
    "panchkula",
    "zirakpur",
    "kharar",
  ];

  const normalizedCities = rawCities
    .filter(Boolean)
    .map((city) => city.trim().toLowerCase())
    .filter((city) => TRICITY_CITIES.includes(city)); // only count valid Tricity cities

  const uniqueCityCount = new Set(normalizedCities).size;

  res.json({
    success: true,
    data: {
      properties: propertyCount,
      projects: projectCount,
      cities: uniqueCityCount, // will now correctly show 5 max
    },
  });
});

export {
  createProperty,
  getProperties,
  getPropertyBySlug,
  getPropertyById,
  updateProperty,
  deleteProperty,
  getOwnedProperties,
  createWhatsAppLead,
  getCompareProperties,
  getSimilarProperties,
  recordPropertyView,
  getHeroStats,
  getPropertiesForSitemap,
  getSeoGeoListings,
};

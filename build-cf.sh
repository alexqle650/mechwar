#!/bin/sh
# Build for Cloudflare Pages: lays the site out as folders, so no redirect rules are needed.
#   /             -> The Index (hub.html)
#   /mechwar/     -> Mech Wars (index.html)
#   /pixelknight/ -> Pixel Knight (pixelknight.html)
# Cloudflare settings: Build command "sh build-cf.sh", Build output directory "dist".
set -e
rm -rf dist
mkdir -p dist/mechwar dist/pixelknight
cp hub.html dist/index.html
cp index.html dist/mechwar/index.html
cp pixelknight.html dist/pixelknight/index.html
echo "Built dist/ for Cloudflare Pages"

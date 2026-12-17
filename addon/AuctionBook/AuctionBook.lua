--[[
  Auction Book. Tips come from Suggestions.lua, written when the dataset
  is rebuilt. Browse scan compares the cheapest listing with those tips.
  Click a tip (or Shift-click an item while the AH is open) to push the
  name into the auction house search bar.
]]

local ADDON = "Auction Book"
local DEFAULT_HOUSE = "eu-normal-alliance"
local NEUTRAL = { ["Booty Bay"] = true, ["Gadgetzan"] = true, ["Everlook"] = true }
local KIND_FILTERS = {
  { key = "all", label = "All" },
  { key = "cycle", label = "Cycle" },
  { key = "craft", label = "Craft" },
  { key = "scarcity", label = "Scarce" },
  { key = "bundle", label = "Bundle" },
  { key = "timing", label = "Timing" },
  { key = "trap", label = "Trap" },
  { key = "season", label = "Season" },
}

local frame
local houseKeys = {}
local byItem = {}
local current
local guessed = false
local prices = {}
local kindFilter = "all"
local scan = { active = false, pending = false, waiting = false, token = 0, lastN = 0, rows = {} }

local function money(copper)
  if copper == nil then return "n/a" end
  local sign = ""
  if copper < 0 then
    sign = "-"
    copper = -copper
  end
  copper = math.floor(copper + 0.5)
  local gold = math.floor(copper / 10000)
  local silver = math.floor((copper % 10000) / 100)
  local left = copper % 100
  local parts = {}
  if gold > 0 then parts[#parts + 1] = gold .. "g" end
  if silver > 0 or gold > 0 then parts[#parts + 1] = silver .. "s" end
  parts[#parts + 1] = left .. "c"
  return sign .. table.concat(parts, " ")
end

local function indexTips()
  houseKeys = {}
  byItem = {}
  local houses = AuctionBookTips and AuctionBookTips.houses or {}
  for key, house in pairs(houses) do
    houseKeys[#houseKeys + 1] = key
    byItem[key] = {}
    for _, tip in ipairs(house) do
      byItem[key][tip.id] = tip
    end
  end
  table.sort(houseKeys)
end

local function rulesetOf(realm)
  local text = (realm or ""):lower()
  if text:find("roleplay pvp", 1, true) or text:find("rppvp", 1, true) or text:find("rp-pvp", 1, true) then
    return "roleplay-pvp"
  end
  if text:find("roleplay", 1, true) or text:find("rp", 1, true) then
    return "roleplay"
  end
  if text:find("normal", 1, true) then
    return "normal"
  end
  if text:find("pvp", 1, true) then
    return "pvp"
  end
  return nil
end

local function detectHouse()
  local portal = (GetCVar and GetCVar("portal") or ""):lower()
  if portal ~= "us" and portal ~= "eu" then return nil end
  local ruleset = rulesetOf(GetRealmName and GetRealmName() or "")
  if not ruleset then return nil end
  local zone = GetZoneText and GetZoneText() or ""
  local sub = GetSubZoneText and GetSubZoneText() or ""
  local faction
  if NEUTRAL[zone] or NEUTRAL[sub] then
    faction = "neutral"
  else
    local group = UnitFactionGroup and UnitFactionGroup("player") or nil
    if group == "Alliance" then faction = "alliance"
    elseif group == "Horde" then faction = "horde"
    end
  end
  if not faction then return nil end
  return portal .. "-" .. ruleset .. "-" .. faction
end

local function parseBlob(blob)
  local map = {}
  if not blob or blob == "" then return map end
  for id, price in blob:gmatch("(%d+),(%d+),%d+") do
    map[tonumber(id)] = tonumber(price)
  end
  return map
end

local function loadPrices()
  prices = {}
  local saved = AuctionBookDB and AuctionBookDB.scan
  if saved and saved.house == current and saved.blob then
    prices = parseBlob(saved.blob)
  end
end

local function houseLabel(key)
  local house = AuctionBookTips and AuctionBookTips.houses and AuctionBookTips.houses[key]
  if house and house.label then return house.label end
  return key or "no house"
end

local function tipCount(key)
  local house = AuctionBookTips and AuctionBookTips.houses and AuctionBookTips.houses[key]
  if not house then return 0 end
  return #house
end

local function setStatus(text)
  if frame and frame.status then frame.status:SetText(text) end
end

local function itemNameFromLink(link)
  if not link then return nil end
  if GetItemInfo then
    local name = GetItemInfo(link)
    if name and name ~= "" then return name end
  end
  return link:match("%[(.-)%]")
end

local function findSearchBox()
  if not AuctionHouseFrame then return nil, nil end
  local bar = AuctionHouseFrame.SearchBar
  if bar and bar.SearchBox then return bar.SearchBox, bar end
  if AuctionHouseFrame.SearchBox then return AuctionHouseFrame.SearchBox, nil end
  return nil, nil
end

local function ensureAuctionHouseShown()
  if AuctionHouseFrame and AuctionHouseFrame:IsShown() then return true end
  print(ADDON .. ": open the auction house first.")
  return false
end

--- Put a name in the AH search bar and run the browse.
local function searchAuctionHouse(name)
  if not name or name == "" then return false end
  if not ensureAuctionHouseShown() then return false end
  local box, bar = findSearchBox()
  if box and box.SetText then
    box:SetText(name)
    if box.HighlightText then box:HighlightText(0, 0) end
    if box.ClearFocus then box:ClearFocus() end
  end
  if bar and bar.SearchButton and bar.SearchButton.Click then
    bar.SearchButton:Click()
  elseif C_AuctionHouse and C_AuctionHouse.SendBrowseQuery then
    C_AuctionHouse.SendBrowseQuery({
      searchString = name,
      sorts = {},
      filters = {},
      itemClassFilters = {},
    })
  else
    print(ADDON .. ": could not reach the auction search bar.")
    return false
  end
  setStatus("AH search: " .. name)
  return true
end

local function searchFromLink(link)
  local name = itemNameFromLink(link)
  if not name then return false end
  return searchAuctionHouse(name)
end

local function tipKind(tip)
  return tip and tip.kind or "cycle"
end

local function tipMatchesFilter(tip)
  if kindFilter == "all" then return true end
  return tipKind(tip) == kindFilter
end

local function compactTip(tip)
  local kind = tipKind(tip)
  local head = tip.name
  if tip.confidence and tip.confidence ~= "" then
    head = head .. "  ·  " .. tip.confidence
  end
  if kind ~= "cycle" then
    head = head .. "  ·  " .. kind
  end
  local lines = { head }
  if tip.buy then
    lines[#lines + 1] = "Buy ≤ " .. money(tip.buy) .. (tip.buyWhen and tip.buyWhen ~= "" and ("  " .. tip.buyWhen) or "")
  end
  if tip.sell then
    lines[#lines + 1] = "List  " .. money(tip.sell) .. (tip.sellWhen and tip.sellWhen ~= "" and ("  " .. tip.sellWhen) or "")
  end
  if tip.profit then
    lines[#lines + 1] = "Edge  " .. money(tip.profit) .. (tip.lot and tip.lot > 0 and ("  lot " .. tostring(tip.lot)) or "")
  elseif tip.lot and tip.lot > 0 then
    lines[#lines + 1] = "Lot " .. tostring(tip.lot)
  end
  local now = prices[tip.id]
  if now then
    local word = "above buy"
    if tip.buy and now <= tip.buy then word = "at/under buy" end
    lines[#lines + 1] = "Browse " .. money(now) .. "  " .. word
  end
  lines[#lines + 1] = "Click to search AH"
  return table.concat(lines, "\n")
end

local function fullTipText(tip)
  local kind = tipKind(tip)
  local lines = { tip.name .. "  (" .. (tip.confidence or "") .. ")  " .. kind }
  if tip.event and tip.event ~= "" then lines[#lines + 1] = tip.event end
  if tip.buy then lines[#lines + 1] = "Buy at or below " .. money(tip.buy) .. "  " .. (tip.buyWhen or "") end
  if tip.sell then lines[#lines + 1] = "List at " .. money(tip.sell) .. "  " .. (tip.sellWhen or "") end
  if tip.profit then lines[#lines + 1] = "Edge after cut and deposit: " .. money(tip.profit) end
  if tip.floor then lines[#lines + 1] = "Do not list below " .. money(tip.floor) end
  if tip.text and tip.text ~= "" then lines[#lines + 1] = tip.text end
  local now = prices[tip.id]
  if now then
    local word = "above the buy"
    if tip.buy and now <= tip.buy then word = "at or under the buy" end
    lines[#lines + 1] = "Cheapest listing " .. money(now) .. ", " .. word .. "."
  end
  return table.concat(lines, "\n")
end

local function listTips()
  local house = AuctionBookTips and AuctionBookTips.houses and AuctionBookTips.houses[current]
  local tips = {}
  if not house then return tips end
  for _, tip in ipairs(house) do
    if tipMatchesFilter(tip) then tips[#tips + 1] = tip end
  end
  return tips
end

local function updateFilterButtons()
  if not frame or not frame.filters then return end
  for _, btn in ipairs(frame.filters) do
    if btn.key == kindFilter then
      btn:GetFontString():SetTextColor(0.95, 0.82, 0.45)
    else
      btn:GetFontString():SetTextColor(0.7, 0.7, 0.7)
    end
  end
end

local function refresh()
  if not frame then return end
  loadPrices()
  local key = current
  local shown = listTips()
  local total = tipCount(key)
  frame.house:SetText(
    houseLabel(key)
      .. "   "
      .. #shown
      .. "/"
      .. total
      .. " tips"
      .. (guessed and "   guessed" or "")
  )
  updateFilterButtons()
  local y = -4
  for i, row in ipairs(frame.rows) do
    local tip = shown[i]
    if tip then
      row.tip = tip
      row.label:SetText(compactTip(tip))
      row:SetPoint("TOPLEFT", frame.content, "TOPLEFT", 4, y)
      row:Show()
      local height = math.max(52, row.label:GetStringHeight() + 12)
      row:SetHeight(height)
      y = y - height - 6
    else
      row.tip = nil
      row:Hide()
    end
  end
  if #shown == 0 then
    frame.empty:Show()
    if total == 0 then
      frame.empty:SetText("No tips for this house in the current book. The arrows walk the houses that have one.")
    else
      frame.empty:SetText("No tips match this filter. Pick All or another kind.")
    end
  else
    frame.empty:Hide()
  end
  frame.content:SetHeight(math.max(1, -y + 8))
end

local function setHouse(key, persist, fromGuess)
  current = key
  guessed = fromGuess and true or false
  if persist and AuctionBookDB then AuctionBookDB.house = key end
  refresh()
end

local function setKindFilter(key)
  kindFilter = key or "all"
  if AuctionBookDB then AuctionBookDB.kindFilter = kindFilter end
  refresh()
end

local function stepHouse(delta)
  if #houseKeys == 0 then return end
  local idx = 1
  for i, key in ipairs(houseKeys) do
    if key == current then idx = i end
  end
  idx = idx + delta
  if idx < 1 then idx = #houseKeys end
  if idx > #houseKeys then idx = 1 end
  setHouse(houseKeys[idx], true, false)
end

local function chooseInitialHouse()
  local saved = AuctionBookDB and AuctionBookDB.house
  if saved then
    setHouse(saved, false, false)
    return
  end
  local guess = detectHouse()
  if guess then
    setHouse(guess, false, true)
    return
  end
  setHouse(DEFAULT_HOUSE, false, false)
end

local function packScan(rows)
  local parts = {}
  for id, pair in pairs(rows) do
    parts[#parts + 1] = tostring(id) .. "," .. tostring(pair[1]) .. "," .. tostring(pair[2] or 0)
  end
  table.sort(parts)
  return table.concat(parts, ";")
end

local function finishScan(partial)
  scan.active = false
  scan.pending = false
  scan.waiting = false
  local n = 0
  for _ in pairs(scan.rows) do n = n + 1 end
  AuctionBookDB.scan = {
    house = current,
    t = time(),
    n = n,
    partial = partial and true or false,
    blob = packScan(scan.rows),
  }
  local word = partial and "partial browse" or "browse"
  setStatus(word .. " saved " .. n .. " listings. Cheapest listing is not the book's 15% price.")
  print(ADDON .. ": " .. word .. " saved " .. n .. " listings for " .. houseLabel(current) .. ".")
  refresh()
end

local function rowCount(rows)
  local n = 0
  for _ in pairs(rows) do n = n + 1 end
  return n
end

local function ingestBrowse()
  if not scan.active or not C_AuctionHouse or not C_AuctionHouse.GetBrowseResults then return end
  local results = C_AuctionHouse.GetBrowseResults() or {}
  for i = 1, #results do
    local row = results[i]
    local key = row.itemKey
    local id = key and key.itemID
    if id and row.minPrice then
      scan.rows[id] = { row.minPrice, row.totalQuantity or 0 }
    end
  end
  local n = rowCount(scan.rows)
  if n == scan.lastN and scan.pending then return end
  scan.lastN = n
  scan.pending = false
  setStatus("Scanning, " .. n .. " listings...")
  if C_AuctionHouse.HasFullBrowseResults and C_AuctionHouse.HasFullBrowseResults() then
    finishScan(false)
    return
  end
  if C_AuctionHouse.IsThrottledMessageSystemReady and C_AuctionHouse.IsThrottledMessageSystemReady() then
    scan.pending = true
    scan.waiting = false
    C_AuctionHouse.RequestMoreBrowseResults()
  else
    scan.waiting = true
  end
end

local function stopScan()
  if not scan.active then return end
  finishScan(true)
end

local function startScan()
  if scan.active then return end
  if not C_AuctionHouse or not C_AuctionHouse.SendBrowseQuery then
    print(ADDON .. ": this client has no auction browse API.")
    return
  end
  if not AuctionHouseFrame or not AuctionHouseFrame:IsShown() then
    print(ADDON .. ": open the auction house, then scan.")
    return
  end
  if C_AuctionHouse.IsThrottledMessageSystemReady and not C_AuctionHouse.IsThrottledMessageSystemReady() then
    print(ADDON .. ": the auction house is still busy. Wait, then scan.")
    return
  end
  if not current then
    print(ADDON .. ": pick a house first. /ab house eu-pvp-horde")
    return
  end
  scan.active = true
  scan.pending = false
  scan.waiting = false
  scan.lastN = 0
  scan.rows = {}
  scan.token = scan.token + 1
  local token = scan.token
  setStatus("Scanning...")
  C_AuctionHouse.SendBrowseQuery({ searchString = "", sorts = {}, filters = {}, itemClassFilters = {} })
  if C_Timer and C_Timer.After then
    C_Timer.After(90, function()
      if scan.active and scan.token == token then finishScan(true) end
    end)
  end
end

local function saveFramePosition()
  if not frame or not AuctionBookDB then return end
  local point, _, relativePoint, x, y = frame:GetPoint(1)
  if point then
    AuctionBookDB.pos = { point = point, relativePoint = relativePoint, x = x, y = y }
  end
end

local function restoreFramePosition()
  if not frame or not AuctionBookDB or not AuctionBookDB.pos then return end
  local pos = AuctionBookDB.pos
  if not pos.point then return end
  frame:ClearAllPoints()
  frame:SetPoint(pos.point, UIParent, pos.relativePoint or pos.point, pos.x or 0, pos.y or 0)
end

local function makeTipRow(parent)
  local row = CreateFrame("Button", nil, parent)
  row:SetSize(424, 56)
  row:RegisterForClicks("LeftButtonUp", "RightButtonUp")
  local bg = row:CreateTexture(nil, "BACKGROUND")
  bg:SetAllPoints()
  bg:SetColorTexture(0.12, 0.12, 0.12, 0.9)
  row.bg = bg
  local hi = row:CreateTexture(nil, "HIGHLIGHT")
  hi:SetAllPoints()
  hi:SetColorTexture(0.35, 0.28, 0.12, 0.35)
  row.label = row:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
  row.label:SetPoint("TOPLEFT", 8, -6)
  row.label:SetPoint("TOPRIGHT", -8, -6)
  row.label:SetJustifyH("LEFT")
  row.label:SetJustifyV("TOP")
  row.label:SetWordWrap(true)
  row.label:SetSpacing(1)
  row:SetScript("OnClick", function(self, button)
    if not self.tip or not self.tip.name then return end
    if button == "RightButton" then
      if GameTooltip then
        GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
        GameTooltip:AddLine(ADDON, 0.89, 0.69, 0.35)
        for line in fullTipText(self.tip):gmatch("[^\n]+") do
          GameTooltip:AddLine(line, 0.9, 0.9, 0.85, true)
        end
        GameTooltip:Show()
      end
      return
    end
    searchAuctionHouse(self.tip.name)
  end)
  row:SetScript("OnEnter", function(self)
    self.bg:SetColorTexture(0.18, 0.16, 0.1, 0.95)
    if self.tip then
      GameTooltip:SetOwner(self, "ANCHOR_LEFT")
      GameTooltip:AddLine(self.tip.name, 0.95, 0.85, 0.55)
      GameTooltip:AddLine("Left-click: put this name in the AH search bar.", 0.75, 0.85, 0.75, true)
      GameTooltip:AddLine("Right-click: full tip text.", 0.7, 0.7, 0.7, true)
      if self.tip.buy then
        GameTooltip:AddLine("Buy ≤ " .. money(self.tip.buy), 0.8, 0.9, 0.75)
      end
      if self.tip.sell then
        GameTooltip:AddLine("List at " .. money(self.tip.sell), 0.95, 0.8, 0.55)
      end
      GameTooltip:Show()
    end
  end)
  row:SetScript("OnLeave", function(self)
    self.bg:SetColorTexture(0.12, 0.12, 0.12, 0.9)
    if GameTooltip then GameTooltip:Hide() end
  end)
  row:Hide()
  return row
end

local function ensureFrame()
  if frame then return end
  frame = CreateFrame("Frame", "AuctionBookFrame", UIParent)
  frame:SetSize(460, 560)
  frame:SetPoint("CENTER")
  frame:SetFrameStrata("HIGH")
  frame:SetMovable(true)
  frame:SetResizable(true)
  if frame.SetResizeBounds then
    frame:SetResizeBounds(360, 360, 720, 900)
  elseif frame.SetMinResize then
    frame:SetMinResize(360, 360)
    frame:SetMaxResize(720, 900)
  end
  frame:SetClampedToScreen(true)
  frame:Hide()
  local edge = frame:CreateTexture(nil, "BACKGROUND")
  edge:SetAllPoints()
  edge:SetColorTexture(0.35, 0.28, 0.14, 0.9)
  local bg = frame:CreateTexture(nil, "BACKGROUND")
  bg:SetPoint("TOPLEFT", 1, -1)
  bg:SetPoint("BOTTOMRIGHT", -1, 1)
  bg:SetColorTexture(0.06, 0.06, 0.06, 0.96)

  local titleBar = CreateFrame("Frame", nil, frame)
  titleBar:SetPoint("TOPLEFT")
  titleBar:SetPoint("TOPRIGHT")
  titleBar:SetHeight(28)
  titleBar:EnableMouse(true)
  titleBar:RegisterForDrag("LeftButton")
  titleBar:SetScript("OnDragStart", function() frame:StartMoving() end)
  titleBar:SetScript("OnDragStop", function()
    frame:StopMovingOrSizing()
    saveFramePosition()
  end)
  local title = titleBar:CreateFontString(nil, "OVERLAY", "GameFontNormal")
  title:SetPoint("LEFT", 12, 0)
  title:SetText(ADDON)
  local close = CreateFrame("Button", nil, frame, "UIPanelButtonTemplate")
  close:SetSize(22, 22)
  close:SetPoint("TOPRIGHT", -6, -4)
  close:SetText("X")
  close:SetScript("OnClick", function() frame:Hide() end)

  local prev = CreateFrame("Button", nil, frame, "UIPanelButtonTemplate")
  prev:SetSize(28, 22)
  prev:SetPoint("TOPLEFT", 10, -34)
  prev:SetText("<")
  prev:SetScript("OnClick", function() stepHouse(-1) end)
  local nextb = CreateFrame("Button", nil, frame, "UIPanelButtonTemplate")
  nextb:SetSize(28, 22)
  nextb:SetPoint("LEFT", prev, "RIGHT", 4, 0)
  nextb:SetText(">")
  nextb:SetScript("OnClick", function() stepHouse(1) end)
  local detect = CreateFrame("Button", nil, frame, "UIPanelButtonTemplate")
  detect:SetSize(56, 22)
  detect:SetPoint("LEFT", nextb, "RIGHT", 4, 0)
  detect:SetText("Here")
  detect:SetScript("OnClick", function()
    local guess = detectHouse()
    if not guess then
      print(ADDON .. ": could not detect this house. Set it with /ab house eu-normal-alliance")
      return
    end
    setHouse(guess, true, true)
    print(ADDON .. ": house set to " .. houseLabel(guess) .. " (detected).")
  end)
  frame.house = frame:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  frame.house:SetPoint("LEFT", detect, "RIGHT", 8, 0)
  frame.house:SetPoint("RIGHT", frame, "RIGHT", -12, 0)
  frame.house:SetJustifyH("LEFT")

  local scanButton = CreateFrame("Button", nil, frame, "UIPanelButtonTemplate")
  scanButton:SetSize(70, 22)
  scanButton:SetPoint("TOPLEFT", 10, -62)
  scanButton:SetText("Scan")
  scanButton:SetScript("OnClick", startScan)
  local stopButton = CreateFrame("Button", nil, frame, "UIPanelButtonTemplate")
  stopButton:SetSize(70, 22)
  stopButton:SetPoint("LEFT", scanButton, "RIGHT", 6, 0)
  stopButton:SetText("Stop")
  stopButton:SetScript("OnClick", stopScan)
  frame.status = frame:CreateFontString(nil, "OVERLAY", "GameFontDisableSmall")
  frame.status:SetPoint("LEFT", stopButton, "RIGHT", 8, 0)
  frame.status:SetPoint("RIGHT", frame, "RIGHT", -10, 0)
  frame.status:SetJustifyH("LEFT")
  frame.status:SetText("Click a tip to search the AH. Shift-click an item while the AH is open.")

  frame.filters = {}
  local filterX = 10
  for i, spec in ipairs(KIND_FILTERS) do
    local btn = CreateFrame("Button", nil, frame)
    btn:SetSize(48, 18)
    btn:SetPoint("TOPLEFT", filterX, -88)
    btn.key = spec.key
    local fs = btn:CreateFontString(nil, "OVERLAY", "GameFontNormalSmall")
    fs:SetAllPoints()
    fs:SetText(spec.label)
    btn:SetFontString(fs)
    btn:SetScript("OnClick", function() setKindFilter(spec.key) end)
    frame.filters[i] = btn
    filterX = filterX + 52
  end

  local scroll = CreateFrame("ScrollFrame", "AuctionBookScroll", frame, "UIPanelScrollFrameTemplate")
  scroll:SetPoint("TOPLEFT", 8, -112)
  scroll:SetPoint("BOTTOMRIGHT", -28, 28)
  frame.content = CreateFrame("Frame", nil, scroll)
  frame.content:SetSize(424, 400)
  scroll:SetScrollChild(frame.content)
  frame.empty = frame.content:CreateFontString(nil, "OVERLAY", "GameFontDisable")
  frame.empty:SetPoint("TOPLEFT", 8, -8)
  frame.empty:SetWidth(400)
  frame.empty:SetJustifyH("LEFT")
  frame.empty:SetText("No tips for this house in the current book.")
  frame.rows = {}
  for i = 1, 40 do
    frame.rows[i] = makeTipRow(frame.content)
  end

  local hint = frame:CreateFontString(nil, "OVERLAY", "GameFontDisableSmall")
  hint:SetPoint("BOTTOMLEFT", 12, 8)
  hint:SetPoint("BOTTOMRIGHT", -12, 8)
  hint:SetJustifyH("LEFT")
  hint:SetText("Shift-click bag/chat items into the open AH search. Tip click searches by name.")

  local grip = CreateFrame("Button", nil, frame)
  grip:SetSize(16, 16)
  grip:SetPoint("BOTTOMRIGHT", -4, 4)
  grip:SetNormalTexture("Interface\\ChatFrame\\UI-ChatIM-SizeGrabber-Up")
  grip:SetHighlightTexture("Interface\\ChatFrame\\UI-ChatIM-SizeGrabber-Highlight")
  grip:SetPushedTexture("Interface\\ChatFrame\\UI-ChatIM-SizeGrabber-Down")
  grip:SetScript("OnMouseDown", function() frame:StartSizing("BOTTOMRIGHT") end)
  grip:SetScript("OnMouseUp", function()
    frame:StopMovingOrSizing()
    saveFramePosition()
    if frame.content then
      frame.content:SetWidth(math.max(300, frame:GetWidth() - 36))
      for _, row in ipairs(frame.rows) do
        row:SetWidth(math.max(280, frame:GetWidth() - 36))
        row.label:SetWidth(math.max(260, frame:GetWidth() - 52))
      end
      refresh()
    end
  end)

  restoreFramePosition()
end

local function toggle()
  ensureFrame()
  if frame:IsShown() then frame:Hide() else frame:Show() refresh() end
end

local function showTip(tooltip, itemID)
  if not current or not byItem[current] then return end
  local tip = byItem[current][itemID]
  if not tip then return end
  local kind = tipKind(tip)
  tooltip:AddLine(" ")
  local label = ADDON .. " (" .. (tip.confidence or "") .. ")"
  if kind ~= "cycle" and kind ~= "season" then label = label .. " [" .. kind .. "]" end
  tooltip:AddLine(label, 0.89, 0.69, 0.35)
  if tip.event and tip.event ~= "" and kind ~= "cycle" and kind ~= "season" then
    tooltip:AddLine(tip.event, 0.85, 0.85, 0.7)
  end
  if tip.buy then
    tooltip:AddLine("Buy at or below " .. money(tip.buy) .. "  " .. (tip.buyWhen or ""), 0.8, 0.9, 0.75)
  end
  if tip.sell then
    tooltip:AddLine("List at " .. money(tip.sell) .. "  " .. (tip.sellWhen or ""), 0.95, 0.8, 0.55)
  end
  if kind == "trap" then
    tooltip:AddLine("Skip: oversupply trap on this house.", 0.95, 0.55, 0.55)
  end
  tooltip:AddLine("Shift-click to search the open AH.", 0.7, 0.78, 0.9)
  local now = prices[tip.id]
  if now then
    local word = "above the buy"
    if tip.buy and now <= tip.buy then word = "at or under the buy" end
    tooltip:AddLine("Cheapest listing " .. money(now) .. ", " .. word .. ".", 0.75, 0.82, 0.9)
  end
end

local function hookTooltip()
  if TooltipDataProcessor and Enum and Enum.TooltipDataType and Enum.TooltipDataType.Item then
    TooltipDataProcessor.AddTooltipPostCall(Enum.TooltipDataType.Item, function(tooltip, data)
      if data and data.id then showTip(tooltip, data.id) end
    end)
    return
  end
  if GameTooltip and GameTooltip.HookScript then
    GameTooltip:HookScript("OnTooltipSetItem", function(tooltip)
      local _, link = tooltip:GetItem()
      local id = link and tonumber(link:match("item:(%d+)"))
      if id then showTip(tooltip, id) end
    end)
  end
end

--- Shift-click item links into the AH search when the house is open.
local function hookShiftClickSearch()
  if ChatEdit_InsertLink then
    local original = ChatEdit_InsertLink
    ChatEdit_InsertLink = function(text)
      if text and AuctionHouseFrame and AuctionHouseFrame:IsShown() then
        local active = ChatEdit_GetActiveWindow and ChatEdit_GetActiveWindow()
        local chatBusy = active and active.HasFocus and active:HasFocus()
        local box = findSearchBox()
        -- Prefer the AH search whenever chat is not typing, or when the search box is focused.
        if (not chatBusy) or (box and box.HasFocus and box:HasFocus()) then
          if searchFromLink(text) then
            return true
          end
        end
      end
      return original(text)
    end
  end
  if type(hooksecurefunc) == "function" and HandleModifiedItemClick then
    hooksecurefunc("HandleModifiedItemClick", function(link)
      if not link then return end
      if IsShiftKeyDown and not IsShiftKeyDown() then return end
      if not AuctionHouseFrame or not AuctionHouseFrame:IsShown() then return end
      local active = ChatEdit_GetActiveWindow and ChatEdit_GetActiveWindow()
      if active and active.HasFocus and active:HasFocus() then return end
      searchFromLink(link)
    end)
  end
end

local function anchorAHButton()
  if AuctionBookAHButton or not AuctionHouseFrame then return end
  local button = CreateFrame("Button", "AuctionBookAHButton", AuctionHouseFrame, "UIPanelButtonTemplate")
  button:SetSize(64, 22)
  button:SetPoint("BOTTOMLEFT", AuctionHouseFrame, "BOTTOMLEFT", 8, 8)
  button:SetText("Book")
  button:SetScript("OnClick", toggle)
end

local events = CreateFrame("Frame")
events:RegisterEvent("ADDON_LOADED")
events:RegisterEvent("AUCTION_HOUSE_SHOW")
events:RegisterEvent("AUCTION_HOUSE_BROWSE_RESULTS_UPDATED")
events:RegisterEvent("AUCTION_HOUSE_BROWSE_RESULTS_ADDED")
events:RegisterEvent("AUCTION_HOUSE_THROTTLED_SYSTEM_READY")
events:SetScript("OnEvent", function(_, event, arg1)
  if event == "ADDON_LOADED" and arg1 == "AuctionBook" then
    AuctionBookDB = AuctionBookDB or {}
    kindFilter = AuctionBookDB.kindFilter or "all"
    indexTips()
    chooseInitialHouse()
    loadPrices()
    hookTooltip()
    hookShiftClickSearch()
    return
  end
  if event == "AUCTION_HOUSE_SHOW" then
    anchorAHButton()
    local guess = detectHouse()
    if guess and (not AuctionBookDB.house) then
      setHouse(guess, false, true)
    end
    return
  end
  if event == "AUCTION_HOUSE_THROTTLED_SYSTEM_READY" then
    if scan.active and scan.waiting and not scan.pending and C_AuctionHouse and C_AuctionHouse.RequestMoreBrowseResults then
      scan.waiting = false
      scan.pending = true
      C_AuctionHouse.RequestMoreBrowseResults()
    end
    return
  end
  if event == "AUCTION_HOUSE_BROWSE_RESULTS_UPDATED" or event == "AUCTION_HOUSE_BROWSE_RESULTS_ADDED" then
    if scan.active then ingestBrowse() end
  end
end)

SLASH_AUCTIONBOOK1 = "/ab"
SLASH_AUCTIONBOOK2 = "/auctionbook"
SlashCmdList.AUCTIONBOOK = function(msg)
  msg = (msg or ""):lower():gsub("^%s+", ""):gsub("%s+$", "")
  if msg == "scan" then
    ensureFrame()
    frame:Show()
    startScan()
    return
  end
  if msg == "stop" then
    stopScan()
    return
  end
  local search = msg:match("^search%s+(.+)$")
  if search then
    searchAuctionHouse(search)
    return
  end
  local key = msg:match("^house%s+([%w%-]+)")
  if key then
    setHouse(key, true, false)
    ensureFrame()
    frame:Show()
    print(ADDON .. ": house set to " .. houseLabel(key) .. ".")
    return
  end
  if msg == "house" or msg == "here" then
    local guess = detectHouse()
    if msg == "here" and guess then
      setHouse(guess, true, true)
      ensureFrame()
      frame:Show()
      print(ADDON .. ": house set to " .. houseLabel(guess) .. " (detected).")
      return
    end
    print(ADDON .. ": showing " .. tostring(current) .. (guessed and " (guessed)" or "") .. ". Detected " .. tostring(guess) .. ".")
    print("Set it with /ab house eu-pvp-horde or /ab here")
    return
  end
  toggle()
end

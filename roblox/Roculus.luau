--!strict
--[[
	The one module a game needs to report to Roculus. It starts the first time it is required
	and says hello to the server, which adds the game to the dashboard's menu.

	    local Roculus = require(ServerScriptService.Roculus)

	    -- Anything your anti-cheat measures:
	    Roculus:Report(player, {
	    	Category = "movement",
	    	Rule = "MovedTooFar",
	    	Detail = "moved 80 studs, allowed 28",
	    	Mode = "shadow",
	    })

	    -- Or every Remote-Guard violation:
	    Guard.logger:addSink(Roculus:Sink())

	Put RoculusClient inside this module. Per game: allow HTTP requests, and add the shared
	ingest key as a secret named SECRET_NAME.
]]
local RoculusClient = require("@self/RoculusClient")

-- Set once, before turning this into a Roblox package; every game then uses it as it is.
local INGEST_URL = "https://roculus.example.com/v1/events"
local SECRET_NAME = "RoculusApiKey"

export type Category = RoculusClient.Category
export type Mode = RoculusClient.Mode

export type Report = {
	Category: Category,
	Rule: string,
	Detail: string,
	Mode: Mode, -- "enforce" if the game stopped it, "shadow" if it only noticed
	Remote: string?, -- required for the "remote" category
}

local Module = {}

local client = RoculusClient.new({ url = INGEST_URL, secretName = SECRET_NAME })
local serverId = if game.JobId ~= "" then game.JobId else "studio"

game:BindToClose(function()
	client:close()
end)

--[[
	Queues one event; sending happens in the background, so this never yields or errors.
	Studio's test players (UserId 0 or below) are skipped: the API rejects them, and one
	rejected event drops its whole batch.
]]
function Module:Report(player: Player, report: Report)
	if player.UserId <= 0 then
		return
	end
	client:push({
		timestamp = DateTime.now().UnixTimestampMillis,
		serverId = serverId,
		playerId = player.UserId,
		playerName = player.Name,
		category = report.Category,
		remote = report.Remote,
		rule = report.Rule,
		detail = report.Detail,
		mode = report.Mode,
	})
end

-- A Remote-Guard sink that reports its violations.
function Module:Sink()
	return client:sink()
end

return Module

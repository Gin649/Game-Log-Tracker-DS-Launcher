package com.gin649.gltdslauncher;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;

/** Asks RetroAchievements whether a username and Web API key work, for the setup wizard. */
final class RaLogin {

    private RaLogin() {}

    enum State { OK, BAD_KEY, BAD_USER, NOT_CHECKED }

    static final class Result {
        final State state;
        /** The name on the account, as RetroAchievements writes it. Only with OK. */
        final String name;
        /** Both kinds of points together. Only with OK. */
        final long points;
        /** True when RetroAchievements answered but was too busy (with NOT_CHECKED). */
        final boolean busy;

        Result(State state, String name, long points, boolean busy) {
            this.state = state;
            this.name = name;
            this.points = points;
            this.busy = busy;
        }

        /** True when RetroAchievements said no, so the login has to be fixed. */
        boolean refused() {
            return state == State.BAD_KEY || state == State.BAD_USER;
        }
    }

    /** One request, so not for the main thread. */
    static Result check(String user, String key) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL("https://retroachievements.org/API/API_GetUserProfile.php?u="
                    + URLEncoder.encode(user, "UTF-8") + "&y=" + URLEncoder.encode(key, "UTF-8")).openConnection();
            c.setConnectTimeout(8000);
            c.setReadTimeout(12000);
            c.setRequestProperty("Accept", "application/json");
            c.setRequestProperty("User-Agent", "GameLogTrackerDSLauncher/" + BuildConfig.VERSION_NAME);
            int code = c.getResponseCode();
            return read(code, code == 200 ? text(c.getInputStream()) : "");
        } catch (Exception e) {
            return new Result(State.NOT_CHECKED, "", 0, false); // offline, or no answer in time
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /**
     * What an answer means. 401 is a wrong key; 404, 422 and an empty list are a name with no account. Anything else
     * (a 403 from a filter in between, an error on their side) says nothing about the login.
     */
    static Result read(int code, String body) {
        if (code == 401) return new Result(State.BAD_KEY, "", 0, false);
        if (code == 404 || code == 422) return new Result(State.BAD_USER, "", 0, false);
        if (code == 200) {
            if (body.trim().equals("[]")) return new Result(State.BAD_USER, "", 0, false);
            try {
                JSONObject o = new JSONObject(body);
                String name = o.optString("User", "");
                if (!name.isEmpty()) {
                    return new Result(State.OK, name, o.optLong("TotalPoints", 0) + o.optLong("TotalSoftcorePoints", 0), false);
                }
            } catch (Exception ignored) {
            }
        }
        return new Result(State.NOT_CHECKED, "", 0, code == 429);
    }

    private static String text(InputStream in) throws Exception {
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toString("UTF-8");
        } finally {
            in.close();
        }
    }
}

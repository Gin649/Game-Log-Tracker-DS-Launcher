package com.gin649.gltdslauncher;

import android.app.Activity;
import android.app.ActivityOptions;
import android.content.Intent;
import android.os.Bundle;

/**
 * What the app icon opens, and the Home button when the launcher is the home app. It does nothing visible: it brings
 * the tracker to the front on the bottom screen and the art screen to the front on the top screen, then closes. Tapping
 * the icon after another app (an email, say) has covered the top screen therefore brings both screens back, instead of
 * only the bottom one. A game running on the top screen is left alone.
 */
public class LaunchActivity extends Activity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Intent from = getIntent();
        if (from != null && (from.hasCategory(Intent.CATEGORY_HOME) || from.hasCategory(Intent.CATEGORY_SECONDARY_HOME))) {
            ArtWatch.homePressed();
        }
        if (ArtWatch.keepGameInFront()) {
            // The game stays on the top screen and goes on when this closes. The tracker is only opened when something
            // else covers it: opening it again while it is already showing would take the controller from the game.
            if (!MainActivity.showing()) openTracker();
            else if (DisplayPicker.displayOf(this) == DisplayPicker.trackerDisplayId(this)) MainActivity.takeController();
        } else {
            openTracker();
            MainActivity.bringArtToFront(); // when the app is already running; a first start does this itself
        }
        finish();
    }

    private void openTracker() {
        Intent i = new Intent(this, MainActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        try {
            int bottom = DisplayPicker.trackerDisplayId(this);
            if (bottom >= 0) {
                ActivityOptions options = ActivityOptions.makeBasic();
                options.setLaunchDisplayId(bottom);
                startActivity(i, options.toBundle());
            } else {
                startActivity(i);
            }
        } catch (Exception e) {
            startActivity(i);
        }
    }
}

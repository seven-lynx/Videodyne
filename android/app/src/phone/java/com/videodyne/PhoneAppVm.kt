package com.videodyne

import android.app.Application

/**
 * The phone app's view model: everything the shared [AppVm] does. Opening the app does not tune either
 * way - a launch opens the guide on both clients (`FirstRun.start`) - so there is nothing to override;
 * the flavor keeps its own class because the screens are its own.
 */
class PhoneAppVm(app: Application) : AppVm(app)

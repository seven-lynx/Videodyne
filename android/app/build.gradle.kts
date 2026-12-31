import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.plugin.serialization")
}

configure<com.android.build.api.dsl.ApplicationExtension> {
    namespace = "com.videodyne"
    compileSdk = 36

    defaultConfig {
        // Fire TV Stick 4K (2018) runs Fire OS 6 on Android 7.1 (API 25); the floor stays here.
        minSdk = 25
        targetSdk = 36
        versionCode = 19 // above beta 18 on the Fire TV, so a signed package replaces it
        versionName = "0.10.0"

        // The two symbols every variant compiles against. Only `beta` fills them (`buildTypes` below), so a
        // debug or release build holds two empty strings - the tree's behavior until now.
        buildConfigField("String", "VIDEODYNE_SERVER", "\"\"")
        buildConfigField("String", "VIDEODYNE_KEY", "\"\"")
    }

    // Two apps from one module. Both share src/main (API, models, player, view model) and each owns
    // its own MainActivity and UI in src/tv or src/phone: one is driven by a remote, the other by a
    // thumb. Separate application ids so they install side by side and can ship on their own.
    flavorDimensions += "form"
    productFlavors {
        create("tv") {
            dimension = "form"
            applicationId = "com.videodyne.tv"
        }
        create("phone") {
            dimension = "form"
            applicationId = "com.videodyne.app"
        }
    }

    // A build a tester installs: release's rules, the owner's address and key already inside it, and signed
    // with the owner's keystore when the four properties that point at it arrive together. The keystore lives
    // outside the tree, so a build that passes none of them still answers `assembleTvBeta` - unsigned.
    val presetServer = providers.gradleProperty("videodyneServer").orElse("").get()
    val presetKey = providers.gradleProperty("videodyneKey").orElse("").get()
    val keystorePath = providers.gradleProperty("videodyneKeystore").orNull
    val storePassword = providers.gradleProperty("videodyneStorePassword").orNull
    val keyAlias = providers.gradleProperty("videodyneKeyAlias").orNull
    val keyPassword = providers.gradleProperty("videodyneKeyPassword").orNull
    val betaSigning = if (
        keystorePath != null && storePassword != null && keyAlias != null && keyPassword != null
    ) {
        signingConfigs.create("beta") {
            storeFile = file(keystorePath)
            this.storePassword = storePassword
            this.keyAlias = keyAlias
            this.keyPassword = keyPassword
        }
    } else {
        null
    }

    buildTypes {
        // release signs with the owner's keystore when the four properties arrive, the same as beta below;
        // with none of them it stays unsigned, as it always was
        getByName("release") { isMinifyEnabled = false; betaSigning?.let { signingConfig = it } }
        create("beta") {
            initWith(getByName("release"))
            buildConfigField("String", "VIDEODYNE_SERVER", "\"$presetServer\"")
            buildConfigField("String", "VIDEODYNE_KEY", "\"$presetKey\"")
            betaSigning?.let { signingConfig = it }
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    // The free catalog is one file at the root of the repository, written from `src/starters/` by
    // `tools/catalog.mjs`, and both apps carry it: an asset inside the APK, and a test resource so the
    // JVM test reads the bytes the APK ships rather than a copy beside it. The fixture that the
    // generator's Node test reads is a test resource for the same reason - one schedule, two provers.
    sourceSets {
        getByName("main") { assets.srcDir("../../assets") }
        getByName("test") {
            resources.srcDir("../../assets")
            resources.srcDir("../../test/fixtures")
        }
    }
    buildFeatures {
        compose = true
        // `BuildConfig` is off by default since AGP 8, and the two preset fields above live in it.
        buildConfig = true
    }

    // #223: the app's one `RestrictedApi` error is suppressed at its call site, not here - the
    // `@SuppressLint("RestrictedApi")` on `MainActivity.dispatchKeyEvent`
    // (`src/tv/java/com/videodyne/MainActivity.kt`), because that override is the app's whole input
    // handling and every remote key reaches `AppVm.onKey` through it. The nineteen warnings are not
    // this segment's, so only errors fail the run; `:app:lintTvDebug` is run by hand, and no workflow
    // is added (item 31(h)).
    lint {
        abortOnError = true
        warningsAsErrors = false
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
        allWarningsAsErrors.set(true)
    }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2024.09.03"))
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.7")
    implementation("androidx.core:core-ktx:1.13.1")

    val media3 = "1.4.1"
    implementation("androidx.media3:media3-exoplayer:$media3")
    implementation("androidx.media3:media3-exoplayer-hls:$media3")
    implementation("androidx.media3:media3-ui:$media3")

    implementation("io.coil-kt:coil-compose:2.7.0")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.7.3")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")

    testImplementation("junit:junit:4.13.2")
}

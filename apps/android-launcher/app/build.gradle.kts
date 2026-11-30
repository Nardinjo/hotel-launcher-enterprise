plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.ksp)
    alias(libs.plugins.room)
}

android {
    namespace = "com.hle.launcher"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.hle.launcher"
        minSdk = 24
        targetSdk = 35
        // Release builds get both from the git tag (see .github/workflows/release.yml); OTA needs the code to grow.
        versionCode = (project.findProperty("hle.versionCode") as String?)?.toInt() ?: 1
        versionName = (project.findProperty("hle.versionName") as String?) ?: "0.1.0"
        // Factory default from gradle.properties (hle.serverUrl): new TVs connect and ask to be added on first boot.
        buildConfigField("String", "DEFAULT_SERVER_URL", "\"${project.findProperty("hle.serverUrl") ?: ""}\"")
    }

    // Release signing from the environment (CI secrets). Every release must use the same key:
    // Android installs an update only when it is signed like the installed app.
    val releaseKeystore = System.getenv("HLE_KEYSTORE_FILE")?.takeIf { it.isNotBlank() }
    signingConfigs {
        if (releaseKeystore != null) {
            create("release") {
                storeFile = file(releaseKeystore)
                storePassword = System.getenv("HLE_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("HLE_KEY_ALIAS")
                keyPassword = System.getenv("HLE_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            if (releaseKeystore != null) signingConfig = signingConfigs.getByName("release")
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    buildFeatures {
        buildConfig = true
        viewBinding = true
    }
    lint {
        abortOnError = true
        checkReleaseBuilds = true
    }
}

// The Room plugin gives each build variant its own schema output and copies it here afterwards.
// (A shared KSP schemaLocation let the debug and release builds read each other's half-written
// schema file when Gradle ran them in parallel.)
room {
    schemaDirectory("$projectDir/schemas")
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.appcompat)
    implementation(libs.androidx.leanback)
    implementation(libs.androidx.fragment.ktx)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.viewmodel.ktx)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.retrofit)
    implementation(libs.retrofit.kotlinx.serialization)
    implementation(libs.okhttp)
    implementation(libs.okhttp.logging)
    implementation(libs.room.runtime)
    implementation(libs.room.ktx)
    ksp(libs.room.compiler)
    implementation(libs.work.runtime.ktx)
    implementation(libs.androidx.recyclerview)
    // Live TV: HLS, DASH, RTSP, RTMP and MPEG-TS over HTTP or UDP multicast.
    implementation(libs.media3.exoplayer)
    implementation(libs.media3.exoplayer.hls)
    implementation(libs.media3.exoplayer.dash)
    implementation(libs.media3.exoplayer.rtsp)
    implementation(libs.media3.datasource.rtmp)
    implementation(libs.media3.ui)
    // Wi-Fi QR code on the welcome screen.
    implementation(libs.zxing.core)
    // adb client: installs updates through adb on the TV itself when the launcher is not device owner.
    implementation(libs.dadb)
    // org.json ships with Android; the copy pulled in by socket.io would clash with it.
    implementation(libs.socketio.client) {
        exclude(group = "org.json", module = "json")
    }

    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.okhttp.mockwebserver)
    testImplementation(libs.org.json)
}

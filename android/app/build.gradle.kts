import java.security.MessageDigest

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    namespace = "io.github.bhuyainriaoss.vespereel"
    compileSdk = 37
    compileSdkMinor = 1
    defaultConfig {
        applicationId = "io.github.bhuyainriaoss.vespereel"
        minSdk = 26
        targetSdk = 36
        versionCode = 3
        versionName = "0.2.1"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }
    // One file for phones and tablets, and one for the emulator that runs the tests.
    splits { abi { isEnable = true; reset(); include("arm64-v8a", "x86_64"); isUniversalApk = false } }
    buildTypes {
        release {
            // Signed with a test key for now, so it installs directly but is not ready for a store.
            signingConfig = signingConfigs.getByName("debug")
            isMinifyEnabled = false
        }
    }
    testBuildType = "release"
    buildFeatures { compose = true; buildConfig = true }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    packaging {
        jniLibs { useLegacyPackaging = true; pickFirsts += "**/libc++_shared.so"; excludes += setOf("lib/x86/**", "lib/armeabi-v7a/**") } // yt-dlp's Python starts from the unpacked libraries
        resources { excludes += setOf("META-INF/*.md", "META-INF/LICENSE*", "META-INF/NOTICE*", "META-INF/DEPENDENCIES") }
    }
    lint { checkReleaseBuilds = false }
}

/** The speech library is published as a file, not in a package repository. */
val speech = layout.projectDirectory.file("libs/sherpa-onnx.aar").asFile
val sum = "0a8a733aeec4da28f0a22375606ee1c7d8b9c7125babd707a9a0d4e3a3975087"
fun File.sum() = MessageDigest.getInstance("SHA-256").digest(readBytes()).joinToString("") { "%02x".format(it) }
if (!speech.exists() || speech.sum() != sum) {
    speech.parentFile.mkdirs()
    uri("https://github.com/k2-fsa/sherpa-onnx/releases/download/v2.0.4/sherpa-onnx-static-link-onnxruntime-2.0.4.aar").toURL().openStream().use { i -> speech.outputStream().use { i.copyTo(it) } }
    check(speech.sum() == sum) { "The speech library does not match its known checksum." }
}

dependencies {
    implementation(files(speech))
    implementation("dev.jdtech.mpv:libmpv:1.1.0")
    implementation("io.github.junkfood02.youtubedl-android:library:0.18.1")
    implementation("com.microsoft.onnxruntime:onnxruntime-android:1.31.1")
    implementation("org.apache.commons:commons-compress:1.28.0")
    implementation("androidx.core:core:1.20.0")
    implementation("androidx.activity:activity-compose:1.13.1")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.11.1")
    implementation("androidx.compose.foundation:foundation:1.13.1")
    implementation("androidx.compose.ui:ui:1.13.1")
    implementation("androidx.compose.material3:material3:1.5.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0")
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test:runner:1.7.0")
    androidTestImplementation("androidx.test:rules:1.7.0")
    androidTestImplementation("androidx.test.ext:junit:1.3.0")
    androidTestImplementation("androidx.test.uiautomator:uiautomator:2.3.0")
}

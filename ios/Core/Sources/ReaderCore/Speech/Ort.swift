import COnnxRuntime
import Foundation

/// ONNX Runtime said no.
public struct OrtError: LocalizedError {
    let message: String
    public var errorDescription: String? { message }
}

/// ONNX Runtime, which runs the models, through its C interface.
enum Ort {
    // Set once and only read after: ONNX Runtime's own objects, which it
    // allows any thread to use.
    nonisolated(unsafe) static let api: UnsafePointer<OrtApi> = OrtGetApiBase().pointee.GetApi(UInt32(ORT_API_VERSION))!

    /// Errors only: its warnings say where each operation runs.
    nonisolated(unsafe) static let environment: OpaquePointer = {
        var environment: OpaquePointer?
        let status = api.pointee.CreateEnv(ORT_LOGGING_LEVEL_ERROR, "reader", &environment)
        if let status { api.pointee.ReleaseStatus(status) }
        return environment!
    }()

    nonisolated(unsafe) static let allocator: UnsafeMutablePointer<OrtAllocator> = {
        var allocator: UnsafeMutablePointer<OrtAllocator>?
        let status = api.pointee.GetAllocatorWithDefaultOptions(&allocator)
        if let status { api.pointee.ReleaseStatus(status) }
        return allocator!
    }()

    static func check(_ status: OpaquePointer?) throws {
        guard let status else { return }
        let message = api.pointee.GetErrorMessage(status).map { String(cString: $0) } ?? "The model could not be run."
        api.pointee.ReleaseStatus(status)
        throw OrtError(message: message)
    }
}

/// A tensor: numbers in a shape, given to a model or returned by one.
final class Tensor {
    let value: OpaquePointer

    init(owning value: OpaquePointer) {
        self.value = value
    }

    deinit {
        Ort.api.pointee.ReleaseValue(value)
    }

    private static func make<T>(
        _ data: [T], _ shape: [Int], _ type: ONNXTensorElementDataType
    ) throws -> Tensor {
        var value: OpaquePointer?
        let dimensions = shape.map(Int64.init)
        try Ort.check(
            Ort.api.pointee.CreateTensorAsOrtValue(
                Ort.allocator, dimensions, dimensions.count, type, &value))
        let tensor = Tensor(owning: value!)
        var target: UnsafeMutableRawPointer?
        try Ort.check(Ort.api.pointee.GetTensorMutableData(tensor.value, &target))
        data.withUnsafeBytes { source in
            if let target, let base = source.baseAddress {
                target.copyMemory(from: base, byteCount: source.count)
            }
        }
        return tensor
    }

    static func floats(_ values: [Float], shape: [Int]) throws -> Tensor {
        try make(values, shape, ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT)
    }

    static func integers(_ values: [Int64], shape: [Int]) throws -> Tensor {
        try make(values, shape, ONNX_TENSOR_ELEMENT_DATA_TYPE_INT64)
    }

    private func info<R>(_ body: (OpaquePointer) throws -> R) throws -> R {
        var info: OpaquePointer?
        try Ort.check(Ort.api.pointee.GetTensorTypeAndShape(value, &info))
        defer { Ort.api.pointee.ReleaseTensorTypeAndShapeInfo(info) }
        return try body(info!)
    }

    var count: Int {
        get throws {
            try info { info in
                var count = 0
                try Ort.check(Ort.api.pointee.GetTensorShapeElementCount(info, &count))
                return count
            }
        }
    }

    private var type: ONNXTensorElementDataType {
        get throws {
            try info { info in
                var type = ONNX_TENSOR_ELEMENT_DATA_TYPE_UNDEFINED
                try Ort.check(Ort.api.pointee.GetTensorElementType(info, &type))
                return type
            }
        }
    }

    private func read<T>(as: T.Type) throws -> [T] {
        var source: UnsafeMutableRawPointer?
        try Ort.check(Ort.api.pointee.GetTensorMutableData(value, &source))
        let count = try count
        guard let source, count > 0 else { return [] }
        return Array(UnsafeBufferPointer(start: source.assumingMemoryBound(to: T.self), count: count))
    }

    /// Its values as the 32-bit floats the models give audio in.
    func floats() throws -> [Float] {
        guard try type == ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT else {
            throw OrtError(message: "The model returned no audio.")
        }
        return try read(as: Float.self)
    }

    /// Its values as numbers, whatever kind the model gave them in.
    func numbers() throws -> [Double] {
        switch try type {
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT: try read(as: Float.self).map(Double.init)
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_DOUBLE: try read(as: Double.self)
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_INT64: try read(as: Int64.self).map(Double.init)
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_INT32: try read(as: Int32.self).map(Double.init)
        default: throw OrtError(message: "The model returned numbers of a kind Reader does not read.")
        }
    }
}

/// A model loaded and ready to run.
final class Session {
    private let session: OpaquePointer
    let outputNames: [String]

    /// Loads the model in a file. It runs on the processor, on `threads` of
    /// its cores.
    init(file: URL, threads: Int) throws {
        var options: OpaquePointer?
        try Ort.check(Ort.api.pointee.CreateSessionOptions(&options))
        defer { Ort.api.pointee.ReleaseSessionOptions(options) }
        try Ort.check(Ort.api.pointee.SetIntraOpNumThreads(options, Int32(threads)))
        try Ort.check(Ort.api.pointee.SetSessionGraphOptimizationLevel(options, ORT_ENABLE_ALL))
        try Ort.check(Ort.api.pointee.SetSessionLogSeverityLevel(options, 3))
        var session: OpaquePointer?
        try Ort.check(
            Ort.api.pointee.CreateSession(
                Ort.environment, file.path(percentEncoded: false), options, &session))
        self.session = session!
        var count = 0
        try Ort.check(Ort.api.pointee.SessionGetOutputCount(session, &count))
        var names: [String] = []
        for index in 0..<count {
            var name: UnsafeMutablePointer<CChar>?
            try Ort.check(Ort.api.pointee.SessionGetOutputName(session, index, Ort.allocator, &name))
            if let name {
                names.append(String(cString: name))
                _ = Ort.api.pointee.AllocatorFree(Ort.allocator, name)
            }
        }
        outputNames = names
    }

    deinit {
        Ort.api.pointee.ReleaseSession(session)
    }

    /// Runs the model on what it is given, by name, and returns everything
    /// it gives back, by name.
    func run(_ inputs: [String: Tensor]) throws -> [String: Tensor] {
        let names = Array(inputs.keys)
        let values: [OpaquePointer?] = names.map { inputs[$0]!.value }
        var outputs = [OpaquePointer?](repeating: nil, count: outputNames.count)
        let inputNames = names.map { strdup($0) }
        let wanted = outputNames.map { strdup($0) }
        defer {
            inputNames.forEach { free($0) }
            wanted.forEach { free($0) }
        }
        try Ort.check(
            Ort.api.pointee.Run(
                session, nil, inputNames.map { UnsafePointer($0) }, values, names.count,
                wanted.map { UnsafePointer($0) }, outputNames.count, &outputs))
        var result: [String: Tensor] = [:]
        for (name, output) in zip(outputNames, outputs) {
            if let output { result[name] = Tensor(owning: output) }
        }
        return result
    }
}
